// Spelsessie tussen de organisatie (computer, leidend) en de teams (telefoons), via Supabase.
//
// Organisatie: houdt de echte spelstatus bij (reducer uit rules.js). Ze leest de acties van de
// teams uit de database, controleert elke actie met teamAction en schrijft per team een
// gefilterde kopie (teamView) naar team_views. Hoezen gaan pas na de onthulling naar `covers`.
// Muziek, fragmenten en nog niet onthulde gegevens verlaten deze computer nooit.
//
// Telefoon: houdt géén eigen spelstatus bij. Hij toont de laatst ontvangen kopie van zijn eigen
// team, met daarop alleen de eigen, nog niet verwerkte invoer (zodat typen niet hapert).
//
// Betrouwbaarheid:
//   - acties staan in de database: niets gaat verloren als de organisatie even offline is;
//     na herverbinden haalt ze alle gemiste acties op (en periodiek, voor de zekerheid)
//   - (toestel, epoch, seq) is uniek en per toestel oplopend: elke actie telt precies één keer
//   - de telefoon verstuurt acties één voor één en probeert het opnieuw na verbindingsverlies
//   - de organisatie bewaart spelstatus + verwerkte acties lokaal (hervatten na vernieuwen)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { makeTeams, reducer } from '../game/rules.js'
import { actionLater, songKnowledge, teamAction, teamView } from '../game/views.js'
import { client, configured, newId, onWake, serverNow, syncClock } from './transport.js'

export { configured } from './transport.js'

const store = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key))
    } catch {
      return null
    }
  },
  set(key, v) {
    try {
      localStorage.setItem(key, JSON.stringify(v))
    } catch {
      /* privévenster of opslag vol: dan alleen zonder herstel */
    }
  },
  del(key) {
    try {
      localStorage.removeItem(key)
    } catch {
      /* niets */
    }
  },
}

/** Korte, goed leesbare sessiecode (zonder 0/O en 1/I). */
export function newRoomCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const r = new Uint8Array(4)
  crypto.getRandomValues(r)
  return Array.from(r, (x) => abc[x % abc.length]).join('')
}

const ERRORS = {
  team_bezet: 'Dit team is al gekozen op een ander toestel.',
  sessie_onbekend: 'Deze sessie bestaat niet (meer). Scan de QR-code opnieuw.',
  sessie_gesloten: 'Deze sessie is afgesloten.',
  team_onbekend: 'Dit team bestaat niet meer. Kies opnieuw.',
  organisatie_speelt_niet_mee: 'Je bent hier ingelogd als organisatie. Gebruik een ander toestel om mee te spelen.',
  te_veel_acties: 'Even rustig aan…',
}
const message = (e) => {
  const m = String(e?.message ?? e ?? '')
  const key = Object.keys(ERRORS).find((k) => m.includes(k))
  return key ? ERRORS[key] : /fetch|network|Failed/i.test(m) ? 'Geen internetverbinding.' : m || 'Onbekende fout'
}

// ───────────────────────── Organisatie: inloggen ─────────────────────────
/** Inloggen als organisator (e-mail + wachtwoord; account staat in public.organizers). */
export function useOrganizerAuth() {
  const sb = client('org')
  const [state, setState] = useState(() => ({ status: configured ? 'loading' : 'unconfigured', email: null, error: null }))

  useEffect(() => {
    if (!sb) return
    let alive = true
    const check = async (session) => {
      if (!session?.user || session.user.is_anonymous) return alive && setState({ status: 'out', email: null, error: null })
      const { data, error } = await sb.rpc('is_organizer')
      if (!alive) return
      if (error) return setState({ status: 'out', email: session.user.email, error: message(error) })
      setState({ status: data ? 'in' : 'forbidden', email: session.user.email, error: null })
    }
    sb.auth.getSession().then(({ data }) => check(data.session))
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(() => check(session), 0)
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [sb])

  const signIn = useCallback(
    async (email, password) => {
      setState((s) => ({ ...s, status: 'busy', error: null }))
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
      if (error) setState({ status: 'out', email: null, error: /invalid/i.test(error.message) ? 'Onjuist e-mailadres of wachtwoord.' : message(error) })
    },
    [sb],
  )
  const signOut = useCallback(() => sb?.auth.signOut(), [sb])
  return { ...state, signIn, signOut }
}

/** Nieuwe sessie in de database. Geeft de (eventueel nieuwe) code terug. */
export async function createSession(code, teams) {
  const sb = client('org')
  if (!sb) throw new Error('De online-verbinding is niet ingesteld')
  const names = teams.map((t, i) => String(t.name ?? '').trim().slice(0, 40) || `Team ${i + 1}`)
  for (let attempt = 0; attempt < 6; attempt++) {
    const { error } = await sb.from('sessions').insert({ code, teams: names })
    if (!error) return code
    if (error.code !== '23505') throw new Error(message(error)) // 23505 = code al in gebruik
    code = newRoomCode()
  }
  throw new Error('Kon geen vrije sessiecode vinden')
}

/** Oude sessie afsluiten (telefoons kunnen er dan niet meer in). */
export async function closeSession(code) {
  const sb = client('org')
  if (sb && code) await sb.from('sessions').update({ status: 'closed' }).eq('code', code)
}

// ───────────────────────── Organisatie: lopende sessie ─────────────────────────
const HOST_KEY = 'jukebox-host'

/** Opgeslagen lopende sessie van de organisatie (om na vernieuwen verder te kunnen). */
export const hostSave = {
  load: () => store.get(HOST_KEY),
  save: (v) => store.set(HOST_KEY, v),
  clear: () => store.del(HOST_KEY),
}

/**
 * @param room     sessiecode (null = geen sessie)
 * @param g        volledige spelstatus
 * @param dispatch reducer-dispatch van de organisatie
 * @param covers   kleine hoesjes (data-URL) per nummer; pas na onthulling naar de database
 * @param restore  bij hervatten: eerder verwerkte acties ({ seen, acks }) uit hostSave
 */
export function useHostSession({ room, g, dispatch, covers, restore }) {
  const sb = room ? client('org') : null
  const [status, setStatus] = useState('idle')
  const [members, setMembers] = useState([]) // [{ team, user_id }]
  const [present, setPresent] = useState(() => new Set()) // aanwezige toestellen (user_id)
  const [sid, setSid] = useState(null)
  const gRef = useRef(g)
  gRef.current = g
  const net = useRef({ seen: {}, acks: {} }) // seen: `${user}:${epoch}` → seq · acks: team → { epoch, seq }
  const lastId = useRef(0)
  const published = useRef({}) // team → laatst geschreven JSON
  const uploaded = useRef(new Set()) // nummers waarvan de hoes al in de database staat
  const step = useRef({ key: null, at: 0 })
  const rev = useRef(0)
  const active = useRef(true) // false als een ander tabblad de organisatie heeft overgenomen
  const tab = useMemo(newId, [])
  const since = useMemo(() => Date.now(), [])
  const coversRef = useRef(covers)
  coversRef.current = covers
  const sidRef = useRef(null)
  sidRef.current = sid

  const timer = useRef(null)
  const flushSoon = useRef(() => {})
  const catchUp = useRef(async () => {})
  const held = useRef(new Map())
  const retryHeld = useRef(() => {})

  // Vastgehouden acties opnieuw proberen zodra het spel een stap verder is
  useEffect(() => retryHeld.current(), [g.phase, g.step, g.song])

  useEffect(() => {
    if (!sb) return
    let alive = true
    let channel = null
    let busy = false
    net.current = { seen: { ...(restore?.seen ?? {}) }, acks: { ...(restore?.acks ?? {}) } }
    lastId.current = 0
    published.current = {}
    uploaded.current = new Set()
    active.current = true
    setStatus('connecting')
    setMembers([])
    setPresent(new Set())

    // Acties die vooruitlopen op de organisatie (bijv. na hervatten vanaf een iets oudere opslag)
    // wachten hier per toestel, in volgorde, tot het spel dat moment bereikt. Pas dan verwerkt
    // en bevestigd (ack), dus de telefoon houdt ze zolang als 'onderweg'.
    held.current = new Map()
    const process = (row) => {
      const key = `${row.user_id}:${row.epoch}`
      const a = teamAction(gRef.current, row.team, row.action)
      if (!a && actionLater(gRef.current, row.action)) return false
      net.current.seen[key] = row.seq
      net.current.acks[row.team] = { epoch: row.epoch, seq: row.seq }
      if (a) {
        dispatch(a)
        gRef.current = reducer(gRef.current, a) // volgende actie direct tegen de nieuwe stand controleren
      } // anders niet (meer) toegestaan: bijv. te laat, al ingeleverd, ander nummer
      return true
    }

    /** Acties van teams verwerken (in volgorde; elke actie hoogstens één keer). */
    const handle = (rows) => {
      let changed = false
      for (const row of rows.slice().sort((a, b) => a.id - b.id)) {
        lastId.current = Math.max(lastId.current, row.id)
        const key = `${row.user_id}:${row.epoch}`
        if (row.seq <= (net.current.seen[key] ?? 0)) continue
        const queue = held.current.get(key)
        if (queue) {
          if (!queue.some((r) => r.seq >= row.seq)) queue.push(row)
          continue
        }
        if (process(row)) changed = true
        else held.current.set(key, [row])
      }
      if (changed) flushSoon.current()
    }

    retryHeld.current = () => {
      let changed = false
      for (const [key, queue] of held.current) {
        while (queue.length && process(queue[0])) {
          queue.shift()
          changed = true
        }
        if (!queue.length) held.current.delete(key)
      }
      if (changed) flushSoon.current()
    }

    catchUp.current = async (full) => {
      if (busy || !sidRef.current || !active.current) return
      busy = true
      try {
        let from = full ? 0 : Math.max(0, lastId.current - 500) // marge: late commits niet missen
        for (;;) {
          const { data, error } = await sb.from('actions').select('id, team, user_id, epoch, seq, action').eq('session_id', sidRef.current).gt('id', from).order('id').limit(1000)
          if (error || !data?.length) break
          handle(data)
          from = data[data.length - 1].id
          if (data.length < 1000) break
        }
      } finally {
        busy = false
      }
    }

    const loadMembers = async () => {
      if (!sidRef.current) return
      const { data } = await sb.from('members').select('team, user_id').eq('session_id', sidRef.current)
      if (alive && data) setMembers(data)
    }

    ;(async () => {
      const { data: s, error } = await sb.from('sessions').select('id, status').eq('code', room).maybeSingle()
      if (!alive) return
      if (error || !s) return setStatus('error')
      sidRef.current = s.id
      setSid(s.id)
      await syncClock(sb)
      if (!alive) return
      channel = sb.channel(`jukebox:${s.id}`, { config: { presence: { key: `host:${tab}` } } })
      channel
        .on('presence', { event: 'sync' }, () => {
          const state = channel.presenceState()
          const metas = Object.values(state).flat()
          // Twee organisatieschermen tegelijk: het nieuwste neemt het over
          const newer = metas.some((m) => m.role === 'host' && m.tab !== tab && m.since > since)
          if (newer && active.current) {
            active.current = false
            setStatus('replaced')
          }
          setPresent(new Set(metas.filter((m) => m.role === 'team').map((m) => m.user)))
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'actions', filter: `session_id=eq.${s.id}` }, (p) => active.current && handle([p.new]))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `session_id=eq.${s.id}` }, () => loadMembers())
        .subscribe(async (st) => {
          if (!alive) return
          if (st === 'SUBSCRIBED') {
            if (active.current) setStatus('open')
            await channel.track({ role: 'host', tab, since })
            await loadMembers()
            await catchUp.current(true)
            published.current = {} // alles opnieuw schrijven
            flushSoon.current()
          } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') {
            if (active.current) setStatus('closed')
          }
        })
    })()

    // Vangnet: gemiste realtime-berichten en mislukte schrijfacties periodiek inhalen
    const iv = setInterval(() => {
      catchUp.current(false)
      flushSoon.current()
    }, 10000)
    const offWake = onWake(() => {
      syncClock(sb, 1)
      loadMembers()
      catchUp.current(false)
      published.current = {}
      flushSoon.current()
    })
    return () => {
      alive = false
      clearInterval(iv)
      offWake()
      if (channel) sb.removeChannel(channel)
      sidRef.current = null
      setSid(null)
      setStatus('idle')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, sb])

  // Per team de gefilterde stand schrijven (gebundeld; alleen wat echt veranderd is)
  const writing = useRef(false)
  const flush = async () => {
    timer.current = null
    const id = sidRef.current
    if (!sb || !id || !active.current) return
    if (writing.current) return flushSoon.current()
    writing.current = true
    try {
      const game = gRef.current
      const key = `${game.phase}-${game.step}-${game.song}-${game.nonce}`
      if (step.current.key !== key) step.current = { key, at: Math.round(serverNow()) }

      // Hoezen pas na de onthulling uploaden
      const cv = coversRef.current ?? []
      for (let i = 0; i < game.songs.length; i++) {
        if (!cv[i] || uploaded.current.has(i) || !songKnowledge(game, i).title) continue
        const { error } = await sb.from('covers').upsert({ session_id: id, song: i, data: cv[i] })
        if (!error) uploaded.current.add(i)
      }
      const markers = game.songs.map((_, i) => (uploaded.current.has(i) ? 'db' : null))

      const rows = []
      for (let t = 0; t < game.teams.length; t++) {
        const view = { ...teamView(game, t, { covers: markers }), ack: net.current.acks[t] ?? null, stepAt: step.current.at }
        const json = JSON.stringify(view)
        if (published.current[t] === json) continue
        rev.current = Math.max(rev.current + 1, Date.now()) // oplopend, ook na vernieuwen
        rows.push({ session_id: id, team: t, rev: rev.current, view, json })
      }
      if (rows.length) {
        const { error } = await sb.from('team_views').upsert(rows.map(({ json: _j, ...r }) => r))
        if (!error) for (const r of rows) published.current[r.team] = r.json
        else setTimeout(() => flushSoon.current(), 2000)
      }
    } finally {
      writing.current = false
    }
  }
  flushSoon.current = () => {
    if (!timer.current) timer.current = setTimeout(flush, 40)
  }
  useEffect(() => {
    if (sid) flushSoon.current()
  }, [sid, g, covers])
  useEffect(() => () => clearTimeout(timer.current), [])

  // Teamnamen/aantal (wachtkamer) naar de database, zodat telefoons ze zien
  const names = JSON.stringify(g.teams.map((t) => t.name))
  useEffect(() => {
    if (sb && sid && active.current) sb.from('sessions').update({ teams: JSON.parse(names) }).eq('id', sid).then(() => {})
  }, [sb, sid, names])

  // Verbonden teams = geclaimd én het toestel is nu online
  const online = useMemo(() => [...new Set(members.filter((m) => present.has(m.user_id)).map((m) => m.team))].sort((a, b) => a - b), [members, present])
  useEffect(() => {
    if (room && online.join() !== (g.online ?? []).join()) dispatch({ type: 'set', patch: { online } })
  }, [room, online, g.online, dispatch])

  /** Wat er bij de spelstatus bewaard moet worden om na vernieuwen precies verder te kunnen. */
  const snapshot = useCallback(() => ({ seen: { ...net.current.seen }, acks: { ...net.current.acks } }), [])
  /** Team vrijgeven (bijv. telefoon kwijt): een ander toestel kan het dan claimen. */
  const release = useCallback(async (team) => sb && sid && sb.from('members').delete().eq('session_id', sid).eq('team', team), [sb, sid])

  return { status, online, members, snapshot, release }
}

// ───────────────────────── Telefoon (team) ─────────────────────────
export function useTeamSession(room) {
  const sb = room ? client('team') : null
  const epoch = useMemo(newId, []) // per keer laden: samen met seq de unieke sleutel van een actie
  const [status, setStatus] = useState(room ? (configured ? 'connecting' : 'unconfigured') : 'idle')
  const [hostOn, setHostOn] = useState(false)
  const [info, setInfo] = useState(null) // join_info: teams, bezet, eigen team
  const [view, setView] = useState(null)
  const [coverData, setCoverData] = useState({})
  const [error, setError] = useState(null)
  const [user, setUser] = useState(null)
  const [, bump] = useState(0)
  const queue = useRef([]) // eigen acties: { a, seq, sent } tot de organisatie ze verwerkt heeft
  const seq = useRef(0)
  const sidRef = useRef(null)
  const rev = useRef(-1)
  const team = info?.mine ?? null
  const teamRef = useRef(team)
  teamRef.current = team
  const ch = useRef(null)
  const ops = useRef({})

  useEffect(() => {
    if (!sb) return
    let alive = true
    let channel = null
    let sending = false
    let retry = null
    let lastInfo = 0

    const refreshInfo = async () => {
      lastInfo = Date.now()
      const { data, error } = await sb.rpc('join_info', { p_code: room })
      if (!alive) return
      if (error) return setError(message(error))
      if (!data) {
        setError(ERRORS.sessie_onbekend)
        return setStatus('error')
      }
      if (data.status === 'closed') setError(ERRORS.sessie_gesloten)
      sidRef.current = data.session_id
      setInfo((old) => {
        if (old?.mine != null && data.mine == null) {
          // team kwijt (organisatie gaf het vrij of heeft minder teams): opnieuw kiezen
          setView(null)
          rev.current = -1
          queue.current = []
        }
        return data
      })
      return data
    }

    const applyRow = (row) => {
      if (!row || row.team !== teamRef.current || row.rev <= rev.current) return
      rev.current = row.rev
      const v = { ...row.view, stepLag: row.view.stepAt ? Math.max(0, serverNow() - row.view.stepAt) : 0 }
      if (v.ack?.epoch === epoch) queue.current = queue.current.filter((p) => !(p.sent && p.seq <= v.ack.seq))
      setView(v)
      const need = v.songs.map((s, i) => (s.coverUrl === 'db' ? i : -1)).filter((i) => i >= 0)
      if (need.length) loadCovers(need)
    }
    const loaded = new Set()
    const loadCovers = async (need) => {
      const missing = need.filter((i) => !loaded.has(i))
      if (!missing.length) return
      missing.forEach((i) => loaded.add(i))
      const { data } = await sb.from('covers').select('song, data').eq('session_id', sidRef.current).in('song', missing)
      if (!alive) return
      if (data?.length) setCoverData((c) => ({ ...c, ...Object.fromEntries(data.map((r) => [r.song, r.data])) }))
      else missing.forEach((i) => loaded.delete(i))
    }
    const fetchView = async () => {
      if (!sidRef.current || teamRef.current == null) return
      const { data } = await sb.from('team_views').select('team, rev, view').eq('session_id', sidRef.current).eq('team', teamRef.current).maybeSingle()
      if (alive && data) applyRow(data)
    }

    /** Acties één voor één versturen (volgorde blijft gelijk; bij geen verbinding later opnieuw). */
    const pump = async () => {
      if (sending || !sidRef.current) return
      sending = true
      try {
        for (;;) {
          const p = queue.current.find((x) => !x.sent)
          if (!p) break
          p.seq ??= ++seq.current
          const { error } = await sb.from('actions').insert({ session_id: sidRef.current, team: p.a.team, epoch, seq: p.seq, action: p.a })
          if (!error || error.code === '23505') {
            p.sent = true // (23505: al eerder aangekomen)
            continue
          }
          if (error.code === '42501' || /row-level security|sessie_gesloten/.test(error.message)) {
            queue.current = queue.current.filter((x) => x !== p) // mag niet (meer): niet blijven proberen
            bump((n) => n + 1)
            refreshInfo()
            continue
          }
          clearTimeout(retry)
          retry = setTimeout(pump, 2000) // geen verbinding: straks opnieuw
          break
        }
      } finally {
        sending = false
      }
    }

    ops.current = { refreshInfo, fetchView, pump }

    ;(async () => {
      try {
        let { data } = await sb.auth.getSession()
        if (!data.session) {
          const r = await sb.auth.signInAnonymously()
          if (r.error) throw r.error
          data = r.data
        }
        if (!alive) return
        const uid = data.session?.user?.id ?? data.user?.id
        setUser(uid)
        const joined = await refreshInfo()
        if (!alive || !joined) return
        await syncClock(sb)
        channel = sb.channel(`jukebox:${joined.session_id}`, { config: { presence: { key: `team:${uid}` } } })
        ch.current = channel
        channel
          .on('presence', { event: 'sync' }, () => {
            const metas = Object.values(channel.presenceState()).flat()
            setHostOn(metas.some((m) => m.role === 'host'))
            if (teamRef.current == null || Date.now() - lastInfo > 1500) refreshInfo() // claims/teamnamen bijwerken
          })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'team_views', filter: `session_id=eq.${joined.session_id}` }, (p) => {
            if (p.new?.team !== teamRef.current) return
            if (p.new.view) applyRow(p.new)
            else fetchView() // (te groot voor een realtime-bericht: zelf ophalen)
          })
          .subscribe(async (st) => {
            if (!alive) return
            if (st === 'SUBSCRIBED') {
              setStatus('open')
              await channel.track({ role: 'team', user: uid, team: teamRef.current })
              await fetchView()
              pump()
            } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') setStatus('closed')
          })
      } catch (e) {
        if (alive) {
          setError(message(e))
          setStatus('closed')
        }
      }
    })()

    // Vangnet tegen gemiste berichten; in de teamkeuze vaker (nieuwe namen, bezette teams)
    const iv = setInterval(() => {
      if (teamRef.current == null) refreshInfo()
      else fetchView()
      pump()
    }, 5000)
    const offWake = onWake(() => {
      syncClock(sb, 1)
      refreshInfo()
      fetchView()
      pump()
    })
    return () => {
      alive = false
      clearInterval(iv)
      clearTimeout(retry)
      offWake()
      if (channel) sb.removeChannel(channel)
      ch.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, sb])

  // Eigen team bekendmaken (wie er online is) en de eigen weergave ophalen
  useEffect(() => {
    if (!ch.current || !user) return
    ch.current.track({ role: 'team', user, team })
    rev.current = -1
    ops.current.fetchView?.()
  }, [team, user])

  const pick = useCallback(
    async (t) => {
      setError(null)
      const { data, error } = await sb.rpc('claim_team', { p_code: room, p_team: t })
      if (error) {
        setError(message(error))
        return ops.current.refreshInfo?.()
      }
      queue.current = []
      rev.current = -1
      setView(null)
      setInfo(data)
    },
    [sb, room],
  )
  const leave = useCallback(async () => {
    setError(null)
    queue.current = []
    setView(null)
    rev.current = -1
    await sb.rpc('leave_team', { p_code: room })
    await ops.current.refreshInfo?.()
  }, [sb, room])

  /** Actie van dit team: direct zichtbaar, en ter controle naar de organisatie. */
  const act = useCallback((a) => {
    if (teamRef.current == null) return
    const action = { ...a, team: teamRef.current }
    // Nog niet verstuurde tussenstand van hetzelfde veld vervangen (typen = veel kleine wijzigingen)
    if (action.type === 'draft') queue.current = queue.current.filter((p) => p.sent || !(p.a.type === 'draft' && p.a.song === action.song && p.a.field === action.field))
    if (action.type === 'name') queue.current = queue.current.filter((p) => p.sent || p.a.type !== 'name')
    queue.current = [...queue.current, { a: action, seq: null, sent: false }]
    bump((n) => n + 1)
    ops.current.pump?.()
  }, [])

  // Weergave = versie van de organisatie + eigen nog niet verwerkte invoer (+ hoezen)
  let g = null
  if (view && view.myTeam === team) {
    g = queue.current.reduce((x, p) => reducer(x, p.a), view)
    if (g.songs.some((s) => s.coverUrl === 'db')) g = { ...g, songs: g.songs.map((s, i) => (s.coverUrl === 'db' ? { ...s, coverUrl: coverData[i] } : s)) }
  }
  const teams = view?.teams ?? (info ? makeTeams(info.teams.map((name) => ({ name }))) : [])
  const taken = (info?.taken ?? []).filter((t) => t !== info?.mine)
  const lobby = info ? { teams, online: taken, phase: view?.phase ?? null } : null
  return { status, hostOn, lobby, team, g, pick, leave, act, cid: user, error }
}
