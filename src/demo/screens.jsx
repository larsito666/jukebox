import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TEAMS } from './data.js'
import { answerOf, scores, verdictOf } from './state.js'
import { slotCode } from './Jukebox.jsx'
import { audio } from './audio.js'

const spring = { type: 'spring', stiffness: 260, damping: 22 }

// ───────── Kopbalk ─────────
export function Hud({ state, songs }) {
  const team = TEAMS[state.myTeam]
  const n = `${state.song + 1}/${songs.length}`
  const label = {
    lobby: 'Wachtkamer',
    opening: '',
    intro: `Intro · ${n}`,
    reveal: `Onthulling · ${n}`,
    finale: 'Finale',
  }[state.phase]
  const my = scores(state)[state.myTeam]
  return (
    <header className="hud">
      {state.view === 'organizer' ? (
        <div className="hud-team regie">
          <span className="emblem">◉</span>
          <b>Regie</b>
        </div>
      ) : (
        <div className="hud-team" style={{ '--team': team.color }}>
          <span className="emblem">{team.emblem}</span>
          <b>{team.name}</b>
        </div>
      )}
      <div className="hud-right">
        {state.phase === 'reveal' && state.view === 'team' && (
          <motion.span key={my.total} className="hud-score" initial={{ scale: 1.6 }} animate={{ scale: 1 }}>
            {my.total}
          </motion.span>
        )}
        {label && <span className="hud-phase">{label}</span>}
      </div>
    </header>
  )
}

// ───────── Wachtkamer ─────────
export function Lobby({ state }) {
  return (
    <div className="lobby">
      <div className="lobby-grid">
        {TEAMS.map((t, i) => {
          const on = i < state.joined
          return (
            <motion.div
              key={t.id}
              className={`plaque ${on ? 'on' : ''} ${t.id === state.myTeam ? 'mine' : ''}`}
              style={{ '--team': t.color }}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 * i }}
            >
              <div className="plaque-disc">
                <span>{t.emblem}</span>
              </div>
              <div className="plaque-text">
                <b>{t.name}</b>
                <small>{t.members.join(' & ')}</small>
              </div>
              <i className="plaque-lamp" />
            </motion.div>
          )
        })}
      </div>
      <div className="lobby-wait">
        {state.joined < TEAMS.length ? 'Teams komen binnen' : 'De show begint zo'}
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  )
}

// ───────── Opening ─────────
export function OpeningOverlay({ step }) {
  return (
    <>
      <div className={`blackout ${step === 'dark' ? 'on' : ''}`} />
      {step === 'boot' && <div className="power-sweep" />}
      <AnimatePresence>
        {step === 'banner' && (
          <motion.div className="opening-banner" initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring}>
            <div className="burst" />
            <div className="neon-sign">
              <span className="ns-small">Ronde 1</span>
              <span className="ns-big">Introquiz</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

// ───────── Introquiz: antwoordkaart ─────────
export function AnswerPanel({ state, dispatch }) {
  const s = state.song
  const mine = state.mine[s]
  const titleRef = useRef(null)
  const canSend = mine.artist.trim() || mine.title.trim()
  const submit = (e) => {
    e?.preventDefault()
    if (!canSend) return
    audio.play('coin')
    dispatch({ type: 'submitMine', song: s })
  }
  return (
    <motion.form
      className="answer-card"
      onSubmit={submit}
      initial={{ y: 120, opacity: 0, rotateX: -30 }}
      animate={{ y: 0, opacity: 1, rotateX: 0 }}
      transition={{ ...spring, delay: 0.15 }}
    >
      <div className="strip-card">
        <div className="sc-band">
          <b>{slotCode(s)}</b>
          <span>Wat hoor je?</span>
        </div>
        <label className="sc-field">
          <span>Artiest</span>
          <input
            value={mine.artist}
            onChange={(e) => dispatch({ type: 'draft', song: s, field: 'artist', value: e.target.value })}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="next"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                titleRef.current?.focus()
              }
            }}
          />
        </label>
        <div className="sc-rule" />
        <label className="sc-field">
          <span>Titel</span>
          <input
            ref={titleRef}
            value={mine.title}
            onChange={(e) => dispatch({ type: 'draft', song: s, field: 'title', value: e.target.value })}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="sentences"
            spellCheck={false}
            enterKeyHint="done"
          />
        </label>
      </div>
      <button className="arcade" type="submit" disabled={!canSend}>
        <span className="arcade-cap" />
        <span className="arcade-label">Bevestig</span>
      </button>
    </motion.form>
  )
}

// ───────── Wachtstatus ─────────
export function Waiting({ state, phaseLabel = 'Antwoord ingeworpen' }) {
  const all = state.confirmed.length === TEAMS.length
  return (
    <div className="waiting">
      <motion.div
        className="flying-card"
        initial={{ y: 40, scale: 1, opacity: 1 }}
        animate={{ y: -260, scale: 0.2, opacity: 0 }}
        transition={{ duration: 0.7, ease: [0.5, 0, 0.75, 0] }}
      />
      <motion.div className="waiting-title" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
        {all ? 'Alle teams zijn binnen' : phaseLabel}
      </motion.div>
      <div className="lamps">
        {TEAMS.map((t) => {
          const on = state.confirmed.includes(t.id)
          return (
            <div key={t.id} className={`lamp ${on ? 'on' : ''}`} style={{ '--team': t.color }}>
              <div className="bulb">{t.emblem}</div>
              <small>{t.name}</small>
            </div>
          )
        })}
      </div>
      <div className="eq" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} style={{ '--d': `${(i * 0.13) % 0.9}s` }} />
        ))}
      </div>
    </div>
  )
}

// ───────── Fase 2: tussentitel ─────────
export function Interlude() {
  return (
    <motion.div className="interlude" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
      <div className="marquee">
        <span className="ns-small">Ronde 2</span>
        <span className="ns-big">Onthulling</span>
        <div className="bulbs">
          {Array.from({ length: 26 }, (_, i) => (
            <i key={i} style={{ '--i': i }} />
          ))}
        </div>
      </div>
    </motion.div>
  )
}

// ───────── Onthulling van artiest en titel ─────────
export function RevealCard({ state, song, userFile, condensed }) {
  const cover = song.id === 0 ? userFile?.meta?.coverUrl : null
  return (
    <motion.div
      layout
      className={`reveal-card ${condensed ? 'condensed' : ''}`}
      initial={{ rotateY: -100, opacity: 0, scale: 0.6 }}
      animate={{ rotateY: 0, opacity: 1, scale: 1 }}
      transition={{ ...spring, stiffness: 150 }}
    >
      {!condensed && <div className="rays" />}
      <div className="rc-strip">
        <div className="rc-band">
          <b>{slotCode(state.song)}</b>
        </div>
        <div className="rc-body">
          {cover ? (
            <img className="rc-cover" src={cover} alt="" />
          ) : (
            <div className="rc-disc" style={{ '--label': song.color }} />
          )}
          <div className="rc-text">
            <motion.div layout="position" className="rc-artist">
              {song.artist}
            </motion.div>
            <motion.div layout="position" className="rc-title">
              {song.title}
            </motion.div>
          </div>
        </div>
      </div>
    </motion.div>
  )
}

// ───────── Eigen antwoorden goed/fout ─────────
export function Verdict({ state, song }) {
  const ans = answerOf(state, state.song, state.myTeam)
  const rows = ['artist', 'title'].map((f) => ({ f, text: ans[f], ok: verdictOf(state, state.song, state.myTeam, f).ok }))
  useEffect(() => {
    rows.forEach((r, i) => audio.play(r.ok ? 'correct' : 'wrong', 0.5 + i * 0.7))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.song])
  return (
    <div className="verdict">
      <div className="verdict-head">Jullie antwoord</div>
      {rows.map((r, i) => (
        <motion.div
          key={r.f}
          className={`verdict-row ${r.ok ? 'ok' : 'bad'}`}
          initial={{ x: -40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ delay: 0.15 + i * 0.25 }}
        >
          <small>{r.f === 'artist' ? 'Artiest' : 'Titel'}</small>
          <span className="vr-text">{r.text || '—'}</span>
          <motion.span
            className="stamp"
            initial={{ scale: 3, opacity: 0, rotate: -25 }}
            animate={{ scale: 1, opacity: 1, rotate: -8 }}
            transition={{ delay: 0.5 + i * 0.7, type: 'spring', stiffness: 400, damping: 14 }}
          >
            {r.ok ? '+1' : '✕'}
          </motion.span>
        </motion.div>
      ))}
      {song && null}
    </div>
  )
}

// ───────── Tussenstand ─────────
export function Standings({ state, songs }) {
  const sc = scores(state)
  const max = songs.length * 3
  const order = TEAMS.map((t) => ({ ...t, ...sc[t.id] })).sort((a, b) => b.total - a.total || a.id - b.id)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 500)
    audio.play('drumroll', 0.4)
    audio.play('cymbal', 0.9)
    return () => clearTimeout(id)
  }, [])
  return (
    <div className="standings">
      <div className="st-title">Tussenstand</div>
      <div className="st-list">
        {order.map((t, rank) => (
          <motion.div
            layout
            key={t.id}
            className={`st-row ${t.id === state.myTeam ? 'mine' : ''}`}
            style={{ '--team': t.color }}
            initial={{ opacity: 0, x: 60 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1 * rank, ...spring }}
          >
            <span className="st-rank">{rank + 1}</span>
            <span className="st-emblem">{t.emblem}</span>
            <span className="st-name">{t.name}</span>
            <span className="st-bar">
              <i style={{ width: shown ? `${(t.total / max) * 100}%` : 0 }} />
            </span>
            <Counter value={t.total} className="st-score" />
          </motion.div>
        ))}
      </div>
      <div className="st-legend">
        artiest · titel · tijdlijn — max {max}
      </div>
    </div>
  )
}

export function Counter({ value, className, duration = 900 }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    let raf
    const t0 = performance.now()
    const from = 0
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / duration)
      setV(Math.round(from + (value - from) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, duration])
  return <span className={className}>{v}</span>
}
