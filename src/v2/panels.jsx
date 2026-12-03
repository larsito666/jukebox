// Panelen van het teamscherm (telefoon van één team) in de stijl van de jukebox.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { code } from './scene/JukeboxScene.js'
import { audio } from '../demo/audio.js'
import { fmtPoints, maxScore, allDone, doneTeams, openJudgements, placementOf, ranking, scores, settledSlot, songPoints, teamsOf, timelineBefore, verdictOf } from '../game/rules.js'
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
  if (phase === 'reveal' && step === 'standings') return last ? 'Naar de finale' : 'Volgend nummer'
  if (phase === 'finale') return null
  return null
}

// ───────────────────────── Wachtkamer ─────────────────────────
export function LobbyPanel({ g }) {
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
      <GemRow teams={teams} lit={lit} />
      <p className="p-note">{all ? 'Iedereen is binnen · de organisatie start de show' : 'Wachten op de andere teams…'}</p>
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
          <span className="p-code">{code(s)}</span>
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
        <span className="p-code">{code(g.song)}</span>
      </div>
      <GemRow teams={teamsOf(g)} lit={doneTeams(g)} />
      <p className="p-note">{all ? 'Wachten op de organisatie…' : 'De andere teams luisteren nog'}</p>
    </Plate>
  )
}

// ───────────────────────── Overgang ─────────────────────────
const TRANSITION_LINES = ['Alle antwoorden zijn gegeven', 'Maar niemand weet nog…', 'hoeveel punten hij heeft']

export function TransitionOverlay({ g }) {
  const [line, setLine] = useState(0)
  useEffect(() => {
    if (g.step !== 'build') return setLine(TRANSITION_LINES.length)
    setLine(0)
    const ts = TRANSITION_LINES.map((_, i) => setTimeout(() => setLine(i + 1), 600 + i * 1500))
    return () => ts.forEach(clearTimeout)
  }, [g.step])
  const ready = g.step === 'ready'
  return (
    <motion.div className="g-transition" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="gt-lines">
        <AnimatePresence>
          {!ready &&
            TRANSITION_LINES.slice(0, line).map((l, i) => (
              <motion.p key={l} className={`gt-line l${i}`} initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0 }}>
                {l}
              </motion.p>
            ))}
        </AnimatePresence>
        {ready && <Banner eyebrow="Fase 2" title="Onthulling" sub={`Dezelfde ${g.songCount} nummers · artiest, titel en tijdlijn`} />}
      </div>
      <Plate className="slim">
        <GemRow teams={teamsOf(g)} lit={ready ? teamsOf(g).map((t) => t.id) : []} extra={() => <b className="q">?</b>} />
        <p className="p-note">{ready ? 'Klaar voor de onthulling · de organisatie start fase 2' : `${g.songCount} van ${g.songCount} nummers gespeeld`}</p>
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
        <div className="v-head">Jouw antwoord uit fase 1</div>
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
      <p className="p-note small">{g.song === 0 ? 'De eerste plaat komt automatisch op je tijdlijn' : 'Zo meteen: plaats de plaat op je tijdlijn'}</p>
    </Plate>
  )
}

/**
 * Tijdlijn: de nieuwe plaat staat eerst los boven de tijdlijn; tik op een plek (of gebruik
 * ▲▼) en bevestig. Daarna is de keuze vergrendeld. Na het jaartal schuift de plaat naar de
 * juiste plek.
 */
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
  const pick = (i) => {
    if (locked || result) return
    audio.play('tick')
    setDraft(Math.max(0, Math.min(known.length, i)))
  }
  const rows = []
  for (let i = 0; i <= known.length; i++) {
    if (slot === i) rows.push({ kind: 'new' })
    else if (!locked && !result) rows.push({ kind: 'gap', i })
    if (i < known.length) rows.push({ kind: 'song', s: known[i] })
  }
  const newRow = (floating) => (
    <motion.div layout layoutId="newrec" key="new" className={`tl-row new ${floating ? 'floating' : ''} ${result ? (p?.ok ? 'ok' : 'bad') : ''} ${locked && !result ? 'locked' : ''}`} transition={{ type: 'spring', stiffness: 260, damping: 28 }}>
      <span className="tl-year">{result ? <motion.b initial={{ scale: 2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>{song.year}</motion.b> : '····'}</span>
      <span className="mini-vinyl" style={{ '--label': '#4a3010' }} />
      <span className="tl-text">
        <b>{song.artist}</b>
        <small>{song.title}</small>
      </span>
      {!locked && !result && slot != null && (
        <span className="tl-arrows">
          <button type="button" onClick={() => pick(slot - 1)} disabled={slot === 0} aria-label="Eerder">
            ▲
          </button>
          <button type="button" onClick={() => pick(slot + 1)} disabled={slot === known.length} aria-label="Later">
            ▼
          </button>
        </span>
      )}
      {locked && !result && <span className="lock">🔒</span>}
      {result && (
        <motion.span className="seal" initial={{ scale: 2.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 14, delay: 0.8 }}>
          {p?.ok ? '+1' : '0'}
        </motion.span>
      )}
    </motion.div>
  )
  return (
    <Plate className="tall">
      <div className="p-head">
        <span className="c-eyebrow">{s === 0 ? 'Je tijdlijn begint' : 'Jouw tijdlijn'}</span>
        <span className="p-hint">ouder ↑ · nieuwer ↓</span>
      </div>
      <LayoutGroup>
        {slot == null && newRow(true)}
        <div className="tl">
          {rows.map((r) =>
            r.kind === 'new' ? (
              newRow(false)
            ) : r.kind === 'gap' ? (
              <button key={`gap${r.i}`} type="button" className="tl-gap" onClick={() => pick(r.i)} aria-label="Hier plaatsen">
                <i />
              </button>
            ) : (
              <motion.div layout key={r.s.id} className="tl-row">
                <span className="tl-year">{r.s.year}</span>
                <span className="mini-vinyl" style={{ '--label': r.s.color }} />
                <span className="tl-text">
                  <b>{r.s.artist}</b>
                  <small>{r.s.title}</small>
                </span>
              </motion.div>
            ),
          )}
        </div>
      </LayoutGroup>
      {s === 0 ? (
        <p className="p-note small">Eerste plaat: automatisch geplaatst · iedereen +1</p>
      ) : result ? (
        <p className={`p-note result ${p?.ok ? 'ok' : 'bad'}`}>{p?.ok ? 'Precies goed! +1' : settled ? 'Net mis · de plaat staat nu op de juiste plek' : 'Helaas, niet goed'}</p>
      ) : locked ? (
        <p className="p-note small">
          Keuze vergrendeld · {waiting} / {teamsOf(g).length} {teamsOf(g).length === 1 ? 'team' : 'teams'} klaar
        </p>
      ) : (
        <button className="brass wide" disabled={draft == null} onClick={() => dispatch({ type: 'place', song: s, team: me, slot: draft, lock: true })}>
          <i className="jewel" />
          {draft == null ? 'Tik waar de plaat hoort' : 'Bevestig plaats'}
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
        <span className="c-eyebrow">Tussenstand na {g.song + 1} nummers</span>
        <span className="p-hint">max {max}</span>
      </div>
      <div className="standings">
        {rows.map((t, i) => {
          const gain = songPoints(g, g.song, t.id).total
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
    const w = 3300 + rest.length * 1200 + 600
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
