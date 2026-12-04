// Panelen van het teamscherm (telefoon van één team) in de stijl van de jukebox.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { songNo } from './scene/JukeboxScene.js'
import { audio } from '../demo/audio.js'
import { MAX_NAME, fmtPoints, maxScore, allDone, gainSince, standingsAfter, doneTeams, openJudgements, placementOf, ranking, scores, settledSlot, teamsOf, timelineBefore, verdictOf } from '../game/rules.js'
import { GEMS } from './teams.js'

const panelMotion = {
  initial: { y: 50, opacity: 0 },
  animate: { y: 0, opacity: 1, transition: { type: 'spring', stiffness: 190, damping: 26, delay: 0.2 } },
  exit: { y: 30, opacity: 0, transition: { duration: 0.25 } },
}

export function Plate({ children, className = '' }) {
  return (
    <motion.div className={`plate ${className}`} {...panelMotion}>
      <i className="screw l" />
      <i className="screw r" />
      {children}
    </motion.div>
  )
}

export function Caption({ eyebrow, text }) {
  return (
    <motion.div className="c-caption" {...panelMotion}>
      <span className="c-eyebrow">{eyebrow}</span>
      {text && <span className="c-caption-main">{text}</span>}
    </motion.div>
  )
}

export function Banner({ eyebrow, title, sub }) {
  return (
    <motion.div className="g-banner" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, y: -30 }} transition={{ type: 'spring', stiffness: 120, damping: 14 }}>
      <span className="c-eyebrow">{eyebrow}</span>
      <span className="g-neon">{title}</span>
      {sub && <span className="g-sub">{sub}</span>}
    </motion.div>
  )
}

function GemRow({ teams, lit, label = (t) => t.name, extra }) {
  return (
    <div className={`gems n${teams.length}`}>
      {teams.map((t) => (
        <div key={t.id} className={`gem-lamp ${lit.includes(t.id) ? 'on' : ''}`} style={{ '--gem': GEMS[t.id] }}>
          <i className="gem big">{extra?.(t)}</i>
          <span>{label(t)}</span>
        </div>
      ))}
    </div>
  )
}

/** Demo-knop van de organisatie, zichtbaar wanneer het spel op de organisatie wacht. */
export function OrgCue({ g, advance, dispatch }) {
  const open = openJudgements(g).reduce((n, o) => n + o.open, 0)
  const needJudge = open > 0 && ((g.phase === 'intro' && g.step === 'done' && g.song === g.songCount - 1) || g.phase === 'transition')
  if (needJudge)
    return (
      <button className="org-cue judge" onClick={() => dispatch({ type: 'set', patch: { view: 'organizer' } })}>
        <span>Organisatie</span> Beoordelen ({open} open) ›
      </button>
    )
  const label = orgCueLabel(g)
  if (!label) return null
  return (
    <button className="org-cue" onClick={advance}>
      <span>Organisatie</span> {label} ›
    </button>
  )
}

function orgCueLabel(g) {
  const { phase, step, song } = g
  const last = song === g.songCount - 1
  if (phase === 'lobby') return g.joined === teamsOf(g).length ? 'Start de show' : null
  if (phase === 'intro' && step === 'done') return last ? 'Naar fase 2' : 'Volgend nummer'
  if (phase === 'transition' && step === 'ready') return 'Start fase 2'
  if (phase === 'reveal' && (step === 'standings' || (step === 'result' && !standingsAfter(g, song)))) return last ? 'Naar de finale' : 'Volgend nummer'
  if (phase === 'finale') return null
  return null
}

// ───────────────────────── Wachtkamer ─────────────────────────
/** Telefoon in de wachtkamer: eigen teamnaam kiezen (tot de show begint). */
function TeamNameForm({ g, dispatch }) {
  const me = g.myTeam
  const current = teamsOf(g)[me]?.name ?? ''
  const isDefault = current === `Team ${me + 1}`
  const [value, setValue] = useState(isDefault ? '' : current)
  const clean = value.replace(/\s+/g, ' ').trim()
  const taken = teamsOf(g).some((t) => t.id !== me && t.name.toLowerCase() === clean.toLowerCase())
  const saved = !!clean && clean === current
  return (
    <form
      className="plate-form team-name"
      onSubmit={(e) => {
        e.preventDefault()
        if (!clean || taken || saved) return
        audio.play('coin')
        dispatch({ type: 'name', team: me, name: clean })
        e.currentTarget.querySelector('input')?.blur()
      }}
    >
      <label className="strip">
        <span>Naam</span>
        <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={MAX_NAME} placeholder={`Team ${me + 1}`} autoComplete="off" enterKeyHint="done" />
      </label>
      <button className="brass" disabled={!clean || taken || saved}>
        <i className="jewel" />
        {saved ? 'Opgeslagen ✓' : 'Opslaan'}
      </button>
      {taken && <p className="p-note small">Deze naam is al gekozen</p>}
    </form>
  )
}

export function LobbyPanel({ g, dispatch, mode }) {
  const teams = teamsOf(g)
  const lit = g.live ? (g.online ?? []) : teams.filter((t) => t.id < g.joined).map((t) => t.id)
  const all = lit.length === teams.length
  return (
    <Plate>
      <div className="p-head">
        <span className="c-eyebrow">Wachtkamer</span>
        <span className="p-hint">
          {lit.length} / {teams.length} {teams.length === 1 ? 'team' : 'teams'} binnen
        </span>
      </div>
      {mode === 'team' && <TeamNameForm g={g} dispatch={dispatch} />}
      <GemRow teams={teams} lit={lit} />
      <p className="p-note">{all ? 'Iedereen is binnen' : 'Wachten op de andere teams…'}</p>
    </Plate>
  )
}

// ───────────────────────── Fase 1 ─────────────────────────
export function AnswerPanel({ g, dispatch }) {
  const titleRef = useRef(null)
  const s = g.song
  const me = g.myTeam
  const a = g.answers[s][me]
  const empty = !a.artist.trim() && !a.title.trim()
  const set = (field) => (e) => dispatch({ type: 'draft', song: s, team: me, field, value: e.target.value })
  return (
    <Plate>
      <form
        className="plate-form"
        onSubmit={(e) => {
          e.preventDefault()
          audio.play('coin')
          dispatch({ type: 'submit', song: s, team: me })
        }}
      >
        <div className="p-head">
          <span className="c-eyebrow">Wat hoor je?</span>
          <span className="p-code">{songNo(s, g.songCount)}</span>
        </div>
        <label className="strip">
          <span>Artiest</span>
          <input
            value={a.artist}
            onChange={set('artist')}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoCapitalize="words"
            enterKeyHint="next"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                titleRef.current?.focus()
              }
            }}
          />
        </label>
        <label className="strip">
          <span>Titel</span>
          <input ref={titleRef} value={a.title} onChange={set('title')} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" />
        </label>
        <div className="p-actions">
          <button
            type="button"
            className="brass ghost"
            onClick={() => {
              audio.play('coin')
              for (const field of ['artist', 'title']) dispatch({ type: 'draft', song: s, team: me, field, value: '' })
              dispatch({ type: 'submit', song: s, team: me })
            }}
          >
            Weet ik niet
          </button>
          <button className="brass" disabled={empty}>
            <i className="jewel" />
            Bevestig
          </button>
        </div>
      </form>
    </Plate>
  )
}

export function WaitingPanel({ g }) {
  const all = allDone(g)
  return (
    <Plate>
      <div className="p-head">
        <span className="c-eyebrow">{all ? 'Alle antwoorden binnen' : 'Antwoord vastgelegd'}</span>
        <span className="p-code">{songNo(g.song, g.songCount)}</span>
      </div>
      <GemRow teams={teamsOf(g)} lit={doneTeams(g)} />
      <p className="p-note">{all ? 'Wachten op de organisatie…' : 'De andere teams luisteren nog'}</p>
    </Plate>
  )
}

// ───────────────────────── Overgang ─────────────────────────
export function TransitionOverlay({ g }) {
  const ready = g.step === 'ready'
  return (
    <motion.div className="g-transition" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <Plate className="slim">
        <GemRow teams={teamsOf(g)} lit={ready ? teamsOf(g).map((t) => t.id) : []} extra={() => <b className="q">?</b>} />
        <p className="p-note">{ready ? 'Klaar voor fase 2' : `${g.songCount} van ${g.songCount} nummers gespeeld`}</p>
      </Plate>
    </motion.div>
  )
}

// ───────────────────────── Fase 2 ─────────────────────────
export function VerdictPanel({ g, song, userFile }) {
  const me = g.myTeam
  const ans = g.answers[g.song][me]
  const cover = song.coverUrl ?? (song.id === 0 && !song.fileId ? userFile?.meta?.coverUrl : null)
  const rows = ['artist', 'title'].map((f) => ({ f, label: f === 'artist' ? 'Artiest' : 'Titel', text: ans[f], ...verdictOf(g, g.song, me, f) }))
  return (
    <Plate>
      <div className="reveal-title">
        {cover && <img src={cover} alt="" className="r-cover" />}
        <div>
          <div className="r-artist">{song.artist}</div>
          <div className="r-title">{song.title}</div>
        </div>
      </div>
      <div className="verdicts">
        <div className="v-head">Jouw antwoord</div>
        {rows.map((r, i) => (
          <motion.div
            key={r.f}
            className={`verdict ${r.ok ? 'ok' : r.half ? 'half' : 'bad'}`}
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.7 + i * 0.6 }}
            onAnimationComplete={() => audio.play(r.points > 0 ? 'correct' : 'wrong')}
          >
            <span className="v-label">{r.label}</span>
            <span className={`v-text ${r.text ? '' : 'empty'}`}>{r.text || 'niet ingevuld'}</span>
            <motion.span className="seal" initial={{ scale: 2.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.9 + i * 0.6, type: 'spring', stiffness: 380, damping: 14 }}>
              {r.points > 0 ? `+${fmtPoints(r.points)}` : '0'}
            </motion.span>
          </motion.div>
        ))}
      </div>
    </Plate>
  )
}

/**
 * Tijdlijn: de nieuwe plaat staat eerst los boven de tijdlijn. Sleep hem met de vinger naar zijn
 * plek (bestaande platen schuiven opzij, automatisch scrollen bij de randen) of gebruik ▲▼; hij
 * blijft verplaatsbaar tot 'Bevestig plaats'. Alleen de nieuwe plaat beweegt; de volgorde van de
 * bekende platen ligt vast. Na het jaartal schuift de plaat naar de juiste plek.
 */
const TL_GAP = 4
const TL_PAD = 2
const EDGE = 56 // px vanaf de rand van de lijst waar automatisch scrollen begint
const MAX_SPEED = 16 // px per frame

function TlText({ s }) {
  return (
    <span className="tl-text">
      <b>{s.artist}</b>
      <small>{s.title}</small>
    </span>
  )
}

export function TimelinePanel({ g, dispatch, song, draft, setDraft }) {
  const s = g.song
  const me = g.myTeam
  const known = useMemo(() => timelineBefore(g, s), [g, s])
  const mine = g.place[s][me]
  const locked = s === 0 || !!mine?.locked
  const result = g.step === 'result'
  const p = placementOf(g, s, me)
  const chosen = s === 0 ? 0 : (mine?.slot ?? draft)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!result) return setSettled(false)
    const ts = [setTimeout(() => audio.play(p?.ok ? 'correct' : 'wrong'), 900), setTimeout(() => setSettled(true), 2300)]
    return () => ts.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result])
  const slot = result && settled ? settledSlot(known, song, chosen) : chosen
  const waiting = doneTeams(g).length
  const canMove = !locked && !result

  // ───── Maten: elke rij wordt gemeten (lange namen mogen twee regels beslaan) ─────
  const wrapRef = useRef(null)
  const listRef = useRef(null)
  const rowRefs = useRef(new Map())
  const [heights, setHeights] = useState({})
  const measure = useRef(() => {})
  measure.current = () => {
    const next = {}
    rowRefs.current.forEach((el, key) => el && (next[key] = el.offsetHeight))
    if (Object.keys(next).some((k) => next[k] !== heights[k])) setHeights((h) => ({ ...h, ...next }))
  }
  // Rijhoogtes volgen (lettertype later geladen, draaien van het scherm, lange namen)
  const ro = useMemo(() => (window.ResizeObserver ? new ResizeObserver(() => measure.current()) : null), [])
  useEffect(() => () => ro?.disconnect(), [ro])
  useLayoutEffect(() => {
    rowRefs.current.forEach((el) => el && ro?.observe(el))
    measure.current()
  })
  const hOf = (key) => heights[key] ?? 44

  // ───── Slepen ─────
  const [drag, setDrag] = useState(null) // { from, grab, h, left, width, y, hover }
  const dragRef = useRef(null) // actuele sleepstatus (vinger én automatisch scrollen werken hierop)
  const pointer = useRef(null) // laatste vingerpositie (clientY)
  const flip = useRef(null) // schermpositie van de losgelaten plaat (voor de landingsanimatie)

  // Posities van de bekende platen zonder de nieuwe (voor het bepalen van de plek)
  const base = useMemo(() => {
    let y = TL_PAD
    return known.map((k) => {
      const top = y
      y += hOf(k.id) + TL_GAP
      return { top, mid: top + hOf(k.id) / 2 }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, heights])

  const newAt = drag ? drag.hover : slot
  const newH = drag?.h ?? hOf('new')
  const tops = []
  let newTop = null
  let total = TL_PAD
  for (let i = 0; i <= known.length; i++) {
    if (newAt === i) {
      newTop = total
      total += newH + TL_GAP
    }
    if (i < known.length) {
      tops[i] = total
      total += hOf(known[i].id) + TL_GAP
    }
  }
  // Staat de plaat nog boven de tijdlijn, dan is zijn ruimte al gereserveerd: het paneel blijft
  // tijdens het slepen even groot (anders verschuift de lijst onder de vinger).
  if (slot == null && s > 0 && newAt == null) total += newH + TL_GAP

  const hoverAt = (clientY, d) => {
    const list = listRef.current
    const r = list.getBoundingClientRect()
    const center = clientY - d.grab + d.h / 2
    if (d.from === 'tray' && center < r.top) return null // nog boven de tijdlijn
    const y = center - r.top + list.scrollTop
    let k = 0
    base.forEach((b, i) => b.mid < y && (k = i + 1))
    return k
  }

  const begin = (e, from) => {
    if (!canMove || e.button > 0 || e.target.closest('button')) return
    const el = e.currentTarget
    const rect = el.getBoundingClientRect()
    const wrap = wrapRef.current.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY }
    const id = e.pointerId
    try {
      el.setPointerCapture(id) // vinger blijft bij de plaat, ook buiten de rij
    } catch {
      /* niet ondersteund: de gebeurtenissen komen dan via het element zelf */
    }
    const d0 = { from, grab: e.clientY - rect.top, h: rect.height, left: rect.left - wrap.left, width: rect.width, wrapTop: wrap.top, y: e.clientY, hover: from === 'tray' ? null : slot, live: false }
    dragRef.current = d0
    const move = (ev) => {
      if (ev.pointerId !== id) return
      pointer.current = ev.clientY
      let d = dragRef.current
      if (!d.live) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4) return
        d = { ...d, live: true }
      }
      const hover = hoverAt(ev.clientY, d)
      if (hover !== d.hover && hover != null) audio.play('tick')
      dragRef.current = { ...d, y: ev.clientY, hover }
      setDrag(dragRef.current)
    }
    const end = (ev) => {
      if (ev.pointerId !== id) return
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      pointer.current = null
      const d = dragRef.current
      dragRef.current = null
      if (!d.live) return setDrag(null)
      flip.current = { top: d.y - d.grab }
      setDrag(null)
      if (d.hover != null) setDraft(d.hover)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  // Automatisch scrollen zolang de vinger bij de boven- of onderrand van de lijst is
  const live = !!drag?.live
  useEffect(() => {
    if (!live) return
    let raf
    const step = () => {
      const list = listRef.current
      const y = pointer.current
      const d = dragRef.current
      if (list && y != null && d) {
        const r = list.getBoundingClientRect()
        let v = 0
        if (y < r.top + EDGE) v = -MAX_SPEED * Math.min(1, (r.top + EDGE - y) / EDGE)
        else if (y > r.bottom - EDGE) v = MAX_SPEED * Math.min(1, (y - (r.bottom - EDGE)) / EDGE)
        if (v && !(d.from === 'tray' && y < r.top)) {
          const before = list.scrollTop
          list.scrollTop = before + v
          if (list.scrollTop !== before) {
            const hover = hoverAt(y, d)
            if (hover !== d.hover) {
              if (hover != null) audio.play('tick')
              dragRef.current = { ...d, hover }
              setDrag(dragRef.current)
            }
          }
        }
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live])

  // Landen: van de losgelaten plek vloeiend naar de gekozen plek (FLIP)
  useLayoutEffect(() => {
    const f = flip.current
    if (!f || drag) return
    flip.current = null
    const el = rowRefs.current.get('new')
    if (!el || newTop == null) return
    const dy = f.top - el.getBoundingClientRect().top
    el.style.transition = 'none'
    el.style.transform = `translateY(${newTop + dy}px)`
    void el.offsetHeight
    el.style.transition = ''
    el.style.transform = `translateY(${newTop}px)`
  })

  // Na ▲▼ de nieuwe plaat in beeld houden (na slepen staat hij al in beeld)
  const byArrow = useRef(false)
  useEffect(() => {
    const list = listRef.current
    if (!byArrow.current || !list || newTop == null || drag) return
    byArrow.current = false
    const h = hOf('new')
    if (newTop < list.scrollTop) list.scrollTo({ top: newTop - 8, behavior: 'smooth' })
    else if (newTop + h > list.scrollTop + list.clientHeight) list.scrollTo({ top: newTop + h - list.clientHeight + 8, behavior: 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot])

  const pick = (i) => {
    if (!canMove) return
    byArrow.current = true
    audio.play('tick')
    setDraft(Math.max(0, Math.min(known.length, i)))
  }

  const newBody = (
    <>
      <span className="tl-year">{result ? <motion.b initial={{ scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>{song.year}</motion.b> : '····'}</span>
      <span className="mini-vinyl" style={{ '--label': '#4a3010' }} />
      <TlText s={song} />
      {canMove && (
        <span className="tl-arrows">
          <button type="button" onClick={() => pick(slot - 1)} disabled={slot == null || slot === 0} aria-label={slot == null ? 'In de tijdlijn zetten' : 'Eerder'}>
            ▲
          </button>
          <button type="button" onClick={() => pick(slot == null ? 0 : slot + 1)} disabled={slot === known.length} aria-label={slot == null ? 'In de tijdlijn zetten' : 'Later'}>
            ▼
          </button>
        </span>
      )}
      {canMove && <span className="tl-grip" aria-hidden="true" />}
      {locked && !result && <span className="lock">🔒</span>}
      {result && (
        <motion.span className="seal" initial={{ scale: 2.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 14, delay: 0.8 }}>
          {p?.ok ? '+1' : '0'}
        </motion.span>
      )}
    </>
  )
  const newCls = `tl-row new ${result ? (p?.ok ? 'ok' : 'bad') : ''} ${locked && !result ? 'locked' : ''} ${canMove ? 'movable' : ''}`
  const inTray = slot == null

  return (
    <Plate className="tall">
      <div className="p-head">
        <span className="c-eyebrow">{s === 0 ? 'Je tijdlijn begint' : 'Jouw tijdlijn'}</span>
        <span className="p-hint">ouder ↑ · nieuwer ↓</span>
      </div>
      <div className="tl-wrap" ref={wrapRef}>
        {inTray && (
          <div ref={(el) => rowRefs.current.set('new', el)} className={`${newCls} floating ${drag?.live ? 'ghosted' : ''}`} onPointerDown={(e) => begin(e, 'tray')}>
            {newBody}
          </div>
        )}
        <div className={`tl ${drag?.live ? 'dragging' : ''}`} ref={listRef}>
          <div className="tl-layer" style={{ height: total }}>
            {known.map((k, i) => (
              <div key={k.id} ref={(el) => rowRefs.current.set(k.id, el)} className="tl-row" style={{ transform: `translateY(${tops[i]}px)` }}>
                <span className="tl-year">{k.year}</span>
                <span className="mini-vinyl" style={{ '--label': k.color }} />
                <TlText s={k} />
              </div>
            ))}
            {!inTray && (
              <div key="new" ref={(el) => rowRefs.current.set('new', el)} className={`${newCls} ${drag?.live ? 'ghosted' : ''}`} style={{ transform: `translateY(${newTop ?? 0}px)` }} onPointerDown={(e) => begin(e, 'list')}>
                {newBody}
              </div>
            )}
          </div>
        </div>
        {drag?.live && (
          <div className={`${newCls} lifted`} style={{ top: drag.y - drag.grab - drag.wrapTop, left: drag.left, width: drag.width }}>
            {newBody}
          </div>
        )}
      </div>
      {s === 0 ? (
        <p className="p-note small">Eerste plaat · iedereen +1</p>
      ) : result ? (
        <p className={`p-note result ${p?.ok ? 'ok' : 'bad'}`}>{p?.ok ? 'Precies goed! +1' : settled ? 'Net mis' : 'Helaas, niet goed'}</p>
      ) : locked ? (
        <p className="p-note small">
          Keuze vergrendeld · {waiting} / {teamsOf(g).length} {teamsOf(g).length === 1 ? 'team' : 'teams'} klaar
        </p>
      ) : (
        <button className="brass wide" disabled={draft == null} onClick={() => dispatch({ type: 'place', song: s, team: me, slot: draft, lock: true })}>
          <i className="jewel" />
          {draft == null ? 'Sleep de plaat naar zijn plek' : 'Bevestig plaats'}
        </button>
      )}
    </Plate>
  )
}

export function StandingsPanel({ g }) {
  const sc = scores(g)
  const rows = ranking(sc.map((r) => r.total), teamsOf(g))
  const max = maxScore(g.songCount)
  return (
    <Plate>
      <div className="p-head">
        <span className="c-eyebrow">Tussenstand</span>
      </div>
      <div className="standings">
        {rows.map((t, i) => {
          const gain = gainSince(g, g.song, t.id)
          return (
            <motion.div key={t.id} className={`st ${t.id === g.myTeam ? 'me' : ''}`} style={{ '--gem': GEMS[t.id] }} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + i * 0.12 }}>
              <span className="st-rank">{t.rank}</span>
              <i className="gem" />
              <span className="st-name">{t.name}</span>
              <span className="st-gain">+{fmtPoints(gain)}</span>
              <span className="st-bar">
                <motion.i initial={{ width: 0 }} animate={{ width: `${(t.total / max) * 100}%` }} transition={{ delay: 0.7 + i * 0.12, duration: 1.1, ease: [0.3, 0, 0.2, 1] }} />
              </span>
              <span className="st-score">{fmtPoints(t.total)}</span>
            </motion.div>
          )
        })}
      </div>
    </Plate>
  )
}

// ───────────────────────── Finale ─────────────────────────
/** Moment (ms na de start van de finale) waarop de winnaar verschijnt; ook voor de muziek in GameApp. */
export function finaleWinnerAt(g) {
  const rest = ranking(scores(g).map((r) => r.total), teamsOf(g)).filter((r) => r.rank > 1).length
  return 3300 + rest * 1200 + 600 + 1900
}

export function FinaleOverlay({ g }) {
  const [stage, setStage] = useState('drum') // drum → ranks → winner
  const [shown, setShown] = useState(0)
  const rows = ranking(scores(g).map((r) => r.total), teamsOf(g))
  const winners = rows.filter((r) => r.rank === 1)
  const rest = rows.filter((r) => r.rank > 1).reverse() // laagste eerst
  const max = maxScore(g.songCount)
  useEffect(() => {
    const ts = []
    const at = (ms, fn) => ts.push(setTimeout(fn, ms))
    audio.play('drumroll', 3)
    at(3100, () => setStage('ranks'))
    rest.forEach((_, i) =>
      at(3300 + i * 1200, () => {
        setShown(i + 1)
        audio.play('cymbal')
      }),
    )
    const w = finaleWinnerAt(g) - 1900
    at(w, () => audio.play('drumroll', 1.8))
    at(w + 1900, () => {
      setStage('winner')
      audio.play('fanfare')
    })
    return () => ts.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const confetti = useMemo(
    () =>
      Array.from({ length: 90 }, (_, i) => ({
        x: Math.random() * 100,
        d: Math.random() * 2.5,
        t: 2.8 + Math.random() * 2.5,
        r: Math.random() * 360,
        c: ['#e6c27a', '#f7e3b5', '#e88aa0', '#3fbf8f', '#ffffff'][i % 5],
        w: 6 + Math.random() * 6,
      })),
    [],
  )
  return (
    <motion.div className={`g-finale f-${stage}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <AnimatePresence>
        {stage === 'drum' && (
          <motion.div className="gf-tease" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <span className="c-eyebrow">Einduitslag</span>
            En de winnaar is…
          </motion.div>
        )}
      </AnimatePresence>
      {stage === 'winner' && (
        <motion.div className="gf-winner" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <motion.div className="gf-record" initial={{ y: 120, scale: 0.3, rotate: -200 }} animate={{ y: 0, scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 80, damping: 12 }}>
            <i />
          </motion.div>
          <motion.div className="c-eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>
            {winners.length > 1 ? 'Gedeelde eerste plaats' : 'Winnaar'}
          </motion.div>
          <motion.div className="g-neon big" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.7, type: 'spring', stiffness: 160, damping: 12 }}>
            {winners.map((w) => w.name).join(' & ')}
          </motion.div>
          <motion.div className="gf-score" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.3 }}>
            {fmtPoints(winners[0].total)} <small>/ {max} punten</small>
          </motion.div>
          <div className="confetti">
            {confetti.map((c, i) => (
              <i key={i} style={{ left: `${c.x}%`, background: c.c, width: c.w, height: c.w * 0.45, animationDelay: `${c.d}s`, animationDuration: `${c.t}s`, '--r': `${c.r}deg` }} />
            ))}
          </div>
        </motion.div>
      )}
      {stage !== 'drum' && (
        <Plate className="slim">
          <div className="standings">
            {(stage === 'winner' ? rows : rest.slice(0, shown).reverse()).map((t) => (
              <motion.div key={t.id} layout className={`st ${t.id === g.myTeam ? 'me' : ''} ${t.rank === 1 ? 'first' : ''}`} style={{ '--gem': GEMS[t.id] }} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
                <span className="st-rank">{t.rank}</span>
                <i className="gem" />
                <span className="st-name">{t.name}</span>
                <span className="st-gain" />
                <span className="st-bar">
                  <i style={{ width: `${(t.total / max) * 100}%` }} />
                </span>
                <span className="st-score">{fmtPoints(t.total)}</span>
              </motion.div>
            ))}
          </div>
        </Plate>
      )}
    </motion.div>
  )
}
