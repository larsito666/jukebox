// Schermen voor de online multiplayer: inloggen en sessie aanmaken (organisatie), deelnemen
// (telefoon) en de verbindingsstatus. Zelfde stijl als de rest van het spel (plaatjes, messing knoppen).
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import qrcode from 'qrcode-generator'
import { MAX_TEAMS, makeTeams } from '../game/rules.js'
import { hostSave, newRoomCode, useOrganizerAuth } from '../net/session.js'
import { useCloudQuiz } from '../prep/cloud.js'
import { GEMS } from './teams.js'

const TEAMS_KEY = 'jukebox-teamnamen'
const PHASE_LABEL = { lobby: 'wachtkamer', opening: 'opening', intro: 'fase 1', transition: 'overgang', reveal: 'fase 2', finale: 'finale' }

/** Kleine JPEG-versie van een hoes (data-URL) om naar de telefoons te sturen. */
export async function smallCover(blob, size = 320) {
  const bmp = await createImageBitmap(blob)
  const k = Math.min(1, size / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close?.()
  return c.toDataURL('image/jpeg', 0.82)
}

export function QR({ text }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    return q.createSvgTag({ cellSize: 4, margin: 3, scalable: true })
  }, [text])
  return <div className="qr" role="img" aria-label={`QR-code: ${text}`} dangerouslySetInnerHTML={{ __html: svg }} />
}

function loadNames() {
  try {
    const v = JSON.parse(localStorage.getItem(TEAMS_KEY))
    if (Array.isArray(v) && v.length) return v
  } catch {
    /* niets bewaard */
  }
  return Array.from({ length: MAX_TEAMS }, (_, i) => `Team ${i + 1}`)
}

/** Aantal teams (1–4) en teamnamen. */
function TeamConfig({ count, names, onChange, locked }) {
  return (
    <div className="sess-teams">
      <div className="p-head">
        <span className="c-eyebrow">Teams</span>
        <span className="sess-count">
          {Array.from({ length: MAX_TEAMS }, (_, i) => (
            <button key={i} type="button" className={`sess-n ${count === i + 1 ? 'sel' : ''}`} disabled={locked} onClick={() => onChange(i + 1, names)}>
              {i + 1}
            </button>
          ))}
        </span>
      </div>
      {names.slice(0, count).map((n, i) => (
        <label key={i} className="strip sess-strip" style={{ '--gem': GEMS[i] }}>
          <span>
            <i className="gem" /> {i + 1}
          </span>
          <input
            value={n}
            maxLength={24}
            disabled={locked}
            placeholder={`Team ${i + 1}`}
            onChange={(e) => {
              const next = names.slice()
              next[i] = e.target.value
              onChange(count, next)
            }}
          />
        </label>
      ))}
    </div>
  )
}

const inviteText = (href) => `🎵 Jukebox Muziekquiz\nKlik op onderstaande link, kies je team en speel mee!\n${href}`

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Oudere browsers / geen toestemming: via een tijdelijk tekstveld
    const t = document.createElement('textarea')
    t.value = text
    t.setAttribute('readonly', '')
    t.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(t)
    t.select()
    t.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    t.remove()
    return ok
  }
}

/** Uitnodiging: WhatsApp, link kopiëren, QR-code en per team of er een telefoon verbonden is. */
export function SessionCard({ room, url, teams, online, status, compact = false }) {
  const [copied, setCopied] = useState(null)
  const [big, setBig] = useState(false)
  useEffect(() => {
    if (copied == null) return
    const t = setTimeout(() => setCopied(null), 2200)
    return () => clearTimeout(t)
  }, [copied])
  const href = url?.href
  return (
    <div className={`sess-card ${compact ? 'compact' : ''}`}>
      <div className="p-head">
        <span className="c-eyebrow">Deelnemen</span>
        <span className="sess-code">{room}</span>
      </div>
      {href && (
        <div className="sess-invite">
          <button type="button" className="qr-btn" onClick={() => setBig(true)} aria-label="QR-code groot tonen">
            <QR text={href} />
          </button>
          <div className="sess-share">
            <a className="brass tiny wa" href={`https://wa.me/?text=${encodeURIComponent(inviteText(href))}`} target="_blank" rel="noreferrer">
              Delen via WhatsApp
            </a>
            <button type="button" className="brass ghost tiny" onClick={async () => setCopied(await copyText(href))}>
              {copied === true ? 'Gekopieerd ✓' : copied === false ? 'Kopiëren lukt niet' : 'Kopieer uitnodigingslink'}
            </button>
            <button type="button" className="brass ghost tiny" onClick={() => setBig(true)}>
              QR-code
            </button>
          </div>
          <a className="sess-url" href={href} target="_blank" rel="noreferrer">
            {href}
          </a>
        </div>
      )}
      {big && href && createPortal(
        <div className="qr-full" onClick={() => setBig(false)} role="dialog" aria-label="QR-code">
          <QR text={href} />
          <span className="sess-code">{room}</span>
          <small>Tik om te sluiten</small>
        </div>,
        document.body,
      )}
      {status && status !== 'open' && (
        <div className="go-warn">
          {status === 'replaced'
            ? 'Deze sessie is overgenomen door een ander organisatiescherm.'
            : status === 'error'
              ? 'Deze sessie bestaat niet (meer) voor dit account. Maak een nieuwe sessie.'
              : 'Verbinden met de server…'}
        </div>
      )}
      <div className="sess-status">
        {teams.map((t) => {
          const on = online?.includes(t.id)
          return (
            <div key={t.id} className={`go-lamp ${on ? 'on' : ''}`} style={{ '--gem': GEMS[t.id] }}>
              <i className="gem" />
              <span>{t.name}</span>
              <em>{on ? 'verbonden' : 'wacht…'}</em>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Quiz in de privé-cloud: status, voortgang en (bij verschil) de keuze van de organisator. */
function CloudStatus({ cloud }) {
  const n = cloud.total ? ` ${cloud.done}/${cloud.total}` : ''
  if (cloud.state === 'checking') return <div className="cloud-chip">Quiz controleren in de cloud…</div>
  if (cloud.state === 'down') return <div className="cloud-chip busy">Quiz downloaden…{n}</div>
  if (cloud.state === 'up') return <div className="cloud-chip busy">Quiz opslaan in de cloud…{n}</div>
  if (cloud.state === 'ok') return <div className="cloud-chip ok">Opgeslagen in de cloud</div>
  if (cloud.state === 'protect' || cloud.state === 'conflict')
    return (
      <div className="cloud-chip warn">
        {cloud.state === 'protect' ? 'De quiz in deze browser is onvolledig; de cloudversie blijft bewaard.' : 'De quiz in deze browser verschilt van de cloudversie.'}
        <span className="cloud-actions">
          <button type="button" className="brass ghost tiny" onClick={() => confirm('Cloudversie laden? De quiz in deze browser wordt vervangen.') && cloud.useCloud()}>
            Cloudversie laden
          </button>
          {cloud.state === 'conflict' && (
            <button type="button" className="brass ghost tiny" onClick={() => confirm('Deze versie in de cloud zetten? De cloudversie wordt vervangen.') && cloud.useLocal()}>
              Deze versie opslaan
            </button>
          )}
        </span>
      </div>
    )
  if (cloud.state === 'error')
    return (
      <div className="cloud-chip warn">
        Cloud niet bereikbaar: {cloud.error}
        <span className="cloud-actions">
          <button type="button" className="brass ghost tiny" onClick={cloud.retry}>
            Opnieuw
          </button>
        </span>
      </div>
    )
  return null
}

/** Organisatie, vóór de start: quizstatus, teams, sessie aanmaken/hervatten, QR-code, starten. */
/** Inloggen als organisator (alleen accounts die in Supabase als organisator zijn toegevoegd). */
function OrganizerLogin({ auth }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  if (auth.status === 'unconfigured') return <p className="p-note">De online-verbinding is nog niet ingesteld (Supabase-gegevens ontbreken in deze versie).</p>
  if (auth.status === 'loading') return <p className="p-note">Even geduld…</p>
  if (auth.status === 'forbidden')
    return (
      <>
        <p className="p-note">Het account {auth.email} is geen organisator.</p>
        <button className="brass ghost" onClick={auth.signOut}>
          Uitloggen
        </button>
      </>
    )
  return (
    <form
      className="sess-login"
      onSubmit={(e) => {
        e.preventDefault()
        auth.signIn(email, password)
      }}
    >
      <div className="p-head">
        <span className="c-eyebrow">Inloggen organisatie</span>
      </div>
      <label className="strip sess-strip">
        <span>E-mail</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
      </label>
      <label className="strip sess-strip">
        <span>Wachtwoord</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </label>
      {auth.error && <div className="go-warn">{auth.error}</div>}
      <div className="sess-actions">
        <button className="brass" disabled={auth.status === 'busy'}>
          <i className="jewel" />
          {auth.status === 'busy' ? 'Inloggen…' : 'Inloggen'}
        </button>
      </div>
    </form>
  )
}

export function HostVeil({ ready, source, prepared, g, room, url, session, onConfigure, onCreate, onResume, onStart, onQuizChanged }) {
  const auth = useOrganizerAuth()
  const cloud = useCloudQuiz(source === 'quiz' && auth.status === 'in', onQuizChanged)
  const syncing = ['checking', 'down', 'up'].includes(cloud.state)
  const [err, setErr] = useState(null)
  const [creating, setCreating] = useState(false)
  const [names, setNames] = useState(loadNames)
  const [count, setCount] = useState(() => Math.min(MAX_TEAMS, Math.max(1, Number(localStorage.getItem(TEAMS_KEY + '-n')) || 1)))
  const saved = useMemo(() => hostSave.load(), [])
  const st = source === 'quiz' ? prepared?.status : 'ok'
  const problems = (source === 'quiz' && !syncing && prepared?.problems) || []
  const quizOk = st === 'ok' && problems.length === 0 && !syncing
  const canResume = saved?.room && saved.source === source && saved.songCount === g.songCount && st === 'ok' && !room
  const teams = makeTeams(names.slice(0, count).map((name) => ({ name })))
  const create = async () => {
    setErr(null)
    setCreating(true)
    try {
      await onCreate(teams, newRoomCode())
    } catch (e) {
      setErr(e.message)
    } finally {
      setCreating(false)
    }
  }

  // Wijzigingen bewaren en (in een lopende sessie, nog in de wachtkamer) direct doorvoeren
  const first = useRef(true)
  useEffect(() => {
    try {
      localStorage.setItem(TEAMS_KEY, JSON.stringify(names))
      localStorage.setItem(TEAMS_KEY + '-n', String(count))
    } catch {
      /* niets */
    }
    if (first.current) return void (first.current = false)
    if (room) {
      const t = setTimeout(() => onConfigure(teams), 250)
      return () => clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names, count])

  return (
    <div className="c-veil host-veil">
      <div className="c-veil-inner">
        <div className="c-script">Jukebox</div>
        <div className="c-sub">Organisatie · {source === 'quiz' ? (st === 'ok' ? `${prepared.name ?? 'Muziekquiz'} · ${prepared.count} nummers` : 'voorbereide quiz') : 'demonummers'}</div>
        {st === 'ok' && source === 'quiz' && (
          <div className={`ready-chip ${quizOk ? 'ok' : 'warn'}`}>
            <i />
            {prepared.ready}/{prepared.count} nummers gereed
          </div>
        )}
        {st === 'loading' && <p className="p-note">Quiz laden…</p>}
        {source === 'quiz' && auth.status === 'in' && <CloudStatus cloud={cloud} />}
        {st === 'empty' && !syncing && <p className="p-note">{auth.status !== 'in' ? 'Log in om je quiz te laden.' : cloud.state === 'error' ? 'Er staat nog geen quiz in deze browser.' : 'Er staat nog geen quiz klaar. Zet hem eenmalig klaar via de voorbereiding.'}</p>}
        {st === 'error' && <p className="p-note">Kan de quiz niet laden: {prepared.error}</p>}
        {problems.length > 0 && (
          <div className="veil-problems">
            <b>De quiz is nog niet speelklaar:</b>
            <ul>
              {problems.slice(0, 5).map((p) => (
                <li key={p}>{p}</li>
              ))}
              {problems.length > 5 && <li>… en nog {problems.length - 5}</li>}
            </ul>
          </div>
        )}

        {auth.status !== 'in' && (
          <div className="plate static sess">
            <i className="screw l" />
            <i className="screw r" />
            <OrganizerLogin auth={auth} />
          </div>
        )}
        {auth.status === 'in' && (
        <div className={`plate static sess ${room ? 'with-room' : ''}`}>
          <i className="screw l" />
          <i className="screw r" />
          <div className="sess-grid">
            <TeamConfig
              count={count}
              names={names}
              locked={room && g.phase !== 'lobby'}
              onChange={(n, list) => {
                setCount(n)
                setNames(list)
              }}
            />
            {room && <SessionCard room={room} url={url} teams={g.teams} online={session.online} status={session.status} />}
          </div>
          <div className="sess-actions">
            {!room && (
              <button className="brass" disabled={st !== 'ok' || creating} onClick={create}>
                <i className="jewel" />
                {creating ? 'Sessie aanmaken…' : 'Sessie aanmaken'}
              </button>
            )}
            {canResume && (
              <button className="brass ghost" onClick={() => onResume(saved)}>
                Sessie {saved.room} hervatten · {PHASE_LABEL[saved.g?.phase] ?? ''}
                {saved.g?.phase === 'intro' || saved.g?.phase === 'reveal' ? ` nummer ${saved.g.song + 1}` : ''}
              </button>
            )}
            {room && (
              <>
                <button className="brass" onClick={onStart} disabled={!ready || !quizOk}>
                  <i className="jewel" />
                  {ready ? (g.phase === 'lobby' ? 'Naar de wachtkamer' : 'Verder spelen') : 'Jukebox opwarmen…'}
                </button>
                <button className="brass ghost" disabled={creating} onClick={() => confirm('Nieuwe sessie? Verbonden telefoons moeten dan opnieuw scannen.') && create()}>
                  Nieuwe sessie
                </button>
              </>
            )}
          </div>
          {err && <div className="go-warn">{err}</div>}
          {room && (session.online?.length ?? 0) < g.teams.length && <p className="p-note small">Ontbrekende teams kunnen in de wachtkamer nog aansluiten.</p>}
        </div>
        )}
        {auth.status === 'in' && (
          <button type="button" className="c-link" onClick={auth.signOut}>
            Ingelogd als {auth.email} · uitloggen
          </button>
        )}
        <a className="c-link" href={source === 'quiz' ? '#/voorbereiding' : '#/demo'}>
          {source === 'quiz' ? 'Naar de voorbereiding' : 'Naar de demo'}
        </a>
      </div>
    </div>
  )
}

/** Telefoon, vóór het spel: verbinden en team kiezen. */
export function JoinVeil({ room, net, ready }) {
  const [code, setCode] = useState('')
  if (!room)
    return (
      <div className="c-veil join-veil">
        <div className="c-veil-inner">
          <div className="c-script">Jukebox</div>
          <div className="c-sub">Meedoen</div>
          <form
            className="plate static sess"
            onSubmit={(e) => {
              e.preventDefault()
              if (code.trim()) location.hash = `#/team/${code.trim().toUpperCase()}`
            }}
          >
            <label className="strip">
              <span>Code</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" maxLength={8} />
            </label>
            <button className="brass wide">
              <i className="jewel" />
              Verbinden
            </button>
          </form>
        </div>
      </div>
    )
  const teams = net.lobby?.teams ?? []
  const online = net.lobby?.online ?? []
  const chosen = net.team != null ? teams[net.team] : null
  let note = null
  if (net.status === 'unconfigured') note = 'De online-verbinding is nog niet ingesteld.'
  else if (net.status === 'error') note = net.error ?? 'Deze sessie bestaat niet (meer).'
  else if (!net.lobby) note = net.error ?? 'Verbinden met de jukebox…'
  else if (!teams.length) note = 'Even geduld…'
  return (
    <div className="c-veil join-veil">
      <div className="c-veil-inner">
        <div className="c-script">Jukebox</div>
        <div className="c-sub">Sessie {room}</div>
        <div className="plate static sess">
          <i className="screw l" />
          <i className="screw r" />
          {note ? (
            <p className="p-note">{note}</p>
          ) : chosen ? (
            <>
              <div className="p-head">
                <span className="c-eyebrow">Jouw team</span>
              </div>
              <div className="join-chosen" style={{ '--gem': GEMS[net.team] }}>
                <i className="gem big" />
                <b>{chosen.name}</b>
              </div>
              <p className="p-note small">{!ready ? 'Jukebox opwarmen…' : !net.hostOn ? 'Wachten op de organisatie…' : 'Verbonden · het spel verschijnt zo'}</p>
              <button className="brass ghost" onClick={net.leave}>
                Ander team kiezen
              </button>
            </>
          ) : (
            <>
              <div className="p-head">
                <span className="c-eyebrow">Kies je team</span>
              </div>
              <div className="join-teams">
                {teams.map((t) => (
                  <button key={t.id} type="button" className="join-team" style={{ '--gem': GEMS[t.id] }} disabled={online.includes(t.id)} onClick={() => net.pick(t.id)}>
                    <i className="gem big" />
                    <span>{t.name}</span>
                    {online.includes(t.id) && <small>al gekozen</small>}
                  </button>
                ))}
              </div>
              {net.error && <div className="go-warn">{net.error}</div>}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** Telefoon, tijdens het spel: melding als de verbinding (tijdelijk) weg is. */
export function NetBadge({ net }) {
  if (net.status === 'open' && net.hostOn) return null
  const text = net.status !== 'open' ? 'Verbinding weg · opnieuw verbinden…' : 'Organisatie niet verbonden · even wachten…'
  return <div className="net-badge">{text}</div>
}
