// Subtiel demomenu: navigeren, simuleren en weergave wisselen.
import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TEAMS, correctSlot, placementCorrect } from './data.js'
import { timelineBefore } from './state.js'
import { audio } from './audio.js'

export default function DemoMenu({ state, dispatch, songs, song, advance, setUserFile, userFile, started }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [fileErr, setFileErr] = useState(null)
  const { phase, step } = state
  const last = songs.length - 1

  const go = (p, s = 0, st, prefill = true) => dispatch({ type: 'goto', phase: p, song: s, step: st, prefill })
  const goSong = (d) => {
    const n = Math.max(0, Math.min(last, state.song + d))
    if (phase === 'intro') go('intro', n, 'select')
    else go('reveal', n, 'select')
  }

  const simulate = (good) => {
    const s = state.song
    const my = state.myTeam
    const tl = timelineBefore(state, s)
    if (phase === 'intro') {
      const value = good ? { artist: song.artist, title: song.title } : { artist: 'Boney M.', title: 'Rivers of Babylon' }
      dispatch({ type: 'draft', song: s, field: 'artist', value: value.artist })
      dispatch({ type: 'draft', song: s, field: 'title', value: value.title })
      if (!state.mine[s].submitted && step !== 'select') {
        audio.play('coin')
        dispatch({ type: 'submitMine', song: s })
      }
    }
    if (phase === 'intro' || phase === 'reveal') {
      dispatch({ type: 'judge', song: s, team: my, field: 'artist', value: good })
      dispatch({ type: 'judge', song: s, team: my, field: 'title', value: good })
    }
    if (phase === 'reveal' && step === 'place' && s > 0) {
      const ok = correctSlot(tl, song)
      const wrong = Array.from({ length: tl.length + 1 }, (_, i) => i).find((i) => !placementCorrect(tl, i, song))
      const slot = good || wrong === undefined ? ok : wrong
      dispatch({ type: 'place', song: s, team: my, slot })
      dispatch({ type: 'confirm', team: my })
    }
  }

  const replay = () => {
    if (phase === 'intro' || phase === 'reveal') go(phase, state.song, step === 'interlude' ? 'interlude' : 'select')
    else if (phase === 'opening') go('opening', 0, 'dark')
    else if (phase === 'lobby') go('lobby', 0, 'idle')
    else dispatch({ type: 'replay' })
  }

  const onFile = async (e) => {
    const f = e.target.files?.[0]
    if (!f) return
    setLoading(true)
    setFileErr(null)
    try {
      setUserFile(await audio.loadUserFile(f))
    } catch (err) {
      setFileErr(err.message)
    } finally {
      setLoading(false)
    }
  }

  if (!started) return null

  return (
    <>
      <button className={`demo-fab ${open ? 'open' : ''}`} onClick={() => setOpen((o) => !o)} aria-label="Demomenu">
        DEMO
      </button>
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="dm-scrim" onClick={() => setOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.div
              className="demo-menu"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            >
              <div className="dm-grip" />
              <Row label="Weergave">
                <Seg value={state.view} options={[['team', 'Team'], ['organizer', 'Organisator']]} onChange={(v) => dispatch({ type: 'set', patch: { view: v } })} />
              </Row>
              <Row label="Jij bent">
                <div className="dm-teams">
                  {TEAMS.map((t) => (
                    <button key={t.id} className={state.myTeam === t.id ? 'sel' : ''} style={{ '--team': t.color }} onClick={() => dispatch({ type: 'set', patch: { myTeam: t.id } })}>
                      {t.emblem}
                    </button>
                  ))}
                </div>
              </Row>
              <Row label="Fase">
                <div className="dm-grid">
                  <B on={phase === 'lobby'} onClick={() => go('lobby', 0, 'idle')}>Wachtkamer</B>
                  <B on={phase === 'opening'} onClick={() => go('opening', 0, 'dark')}>Opening</B>
                  <B on={phase === 'intro'} onClick={() => go('intro', 0, 'select')}>Introquiz</B>
                  <B on={phase === 'reveal' && step !== 'standings'} onClick={() => go('reveal', 0, 'interlude')}>Onthulling</B>
                  <B on={step === 'standings'} onClick={() => go('reveal', Math.max(1, state.song), 'standings')}>Tussenstand</B>
                  <B on={phase === 'finale'} onClick={() => go('finale', 0, 'drum')}>Finale</B>
                </div>
              </Row>
              <Row label="Nummer">
                <div className="dm-stepper">
                  <button onClick={() => goSong(-1)} disabled={!(phase === 'intro' || phase === 'reveal') || state.song === 0}>◀</button>
                  <span>
                    {state.song + 1} / {songs.length}
                  </span>
                  <button onClick={() => goSong(1)} disabled={!(phase === 'intro' || phase === 'reveal') || state.song === last}>▶</button>
                  <button className="dm-next" onClick={advance}>Volgende stap</button>
                </div>
              </Row>
              <Row label="Simuleer">
                <div className="dm-grid two">
                  <B onClick={() => simulate(true)} disabled={!(phase === 'intro' || phase === 'reveal')}>✓ Juist</B>
                  <B onClick={() => simulate(false)} disabled={!(phase === 'intro' || phase === 'reveal')}>✕ Fout</B>
                </div>
              </Row>
              <Row label={`Tijdlijn · ${phase === 'reveal' && step === 'place' ? state.song : '–'} platen`}>
                <input
                  className="dm-range"
                  type="range"
                  min="1"
                  max={last}
                  value={phase === 'reveal' ? Math.max(1, state.song) : 1}
                  onChange={(e) => go('reveal', Number(e.target.value), 'place')}
                />
              </Row>
              <Row label="Quiz">
                <Seg
                  value={state.songCount}
                  options={[[10, '10 nummers'], [15, '15 nummers']]}
                  onChange={(v) => dispatch({ type: 'reset', songCount: v })}
                />
              </Row>
              <Row label="Opties">
                <div className="dm-grid three">
                  <B onClick={replay}>↻ Animatie</B>
                  <B on={state.autoplay} onClick={() => dispatch({ type: 'set', patch: { autoplay: !state.autoplay } })}>Autoplay</B>
                  <B on={state.sound} onClick={() => dispatch({ type: 'set', patch: { sound: !state.sound } })}>Geluid</B>
                </div>
              </Row>
              <Row label="Eigen muziek">
                <label className="dm-file">
                  <input type="file" accept=".m4a,.mp3,.wav,audio/*" onChange={onFile} />
                  <span>{loading ? 'Laden…' : userFile ? `♪ ${userFile.name}` : 'Kies bestand voor nummer A1'}</span>
                </label>
                {userFile && <small className="dm-hint">Hoes: {userFile.meta?.coverUrl ? `gevonden (${userFile.meta.coverSource})` : 'niet gevonden'}</small>}
                {fileErr && <small className="dm-hint err">{fileErr}</small>}
              </Row>
              <a className="dm-link" href="#/demo">Nieuw realistisch ontwerp →</a>
              <a className="dm-link" href="#/audiotest">Audiotest (fase 1) →</a>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  )
}

function Row({ label, children }) {
  return (
    <div className="dm-row">
      <div className="dm-label">{label}</div>
      <div className="dm-ctl">{children}</div>
    </div>
  )
}
function B({ on, children, ...p }) {
  return (
    <button className={on ? 'on' : ''} {...p}>
      {children}
    </button>
  )
}
function Seg({ value, options, onChange }) {
  return (
    <div className="dm-seg">
      {options.map(([v, l]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  )
}
