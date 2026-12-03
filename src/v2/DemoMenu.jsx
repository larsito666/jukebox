// Demomenu: het volledige spel doorlopen of direct naar een fase springen.
import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { audio } from '../demo/audio.js'
import { teamsOf } from '../game/rules.js'
import { code } from './scene/JukeboxScene.js'

export default function DemoMenu({ g, dispatch, advance, simulate, setUserFile, source }) {
  const demo = source !== 'quiz'
  const [open, setOpen] = useState(false)
  const inGame = g.phase === 'intro' || g.phase === 'reveal'
  const go = (phase, song = 0, step) => {
    dispatch({ type: 'goto', phase, song, step, prefill: true })
    setOpen(false)
  }
  const goSong = (d) => {
    const s = Math.max(0, Math.min(g.songCount - 1, g.song + d))
    go(g.phase, s, g.phase === 'intro' ? 'select' : 'select')
  }
  const chip = (on, label, onClick, disabled) => (
    <button key={label} className={on ? 'on' : ''} onClick={onClick} disabled={disabled}>
      {label}
    </button>
  )
  return (
    <>
      <button className="demo-btn" onClick={() => setOpen(!open)}>
        DEMO
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="demo-sheet" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}>
            <Row label="Weergave">
              {chip(g.view === 'team', 'Team', () => dispatch({ type: 'set', patch: { view: 'team' } }))}
              {chip(g.view === 'organizer', 'Organisatie', () => dispatch({ type: 'set', patch: { view: 'organizer' } }))}
            </Row>
            <Row label="Jij bent">{teamsOf(g).map((t) => chip(g.myTeam === t.id, t.name, () => dispatch({ type: 'set', patch: { myTeam: t.id } })))}</Row>
            <Row label="Fase">
              {chip(g.phase === 'lobby', 'Wachtkamer', () => go('lobby'))}
              {chip(g.phase === 'opening', 'Opening', () => go('opening', 0, 'dark'))}
              {chip(g.phase === 'intro', 'Fase 1 · intro', () => go('intro', 0, 'select'))}
              {chip(g.phase === 'transition', 'Overgang', () => go('transition', 0, 'build'))}
              {chip(g.phase === 'reveal' && g.step !== 'standings', 'Fase 2 · onthulling', () => go('reveal', 0, 'select'))}
              {chip(g.phase === 'reveal' && g.step === 'standings', 'Tussenstand', () => go('reveal', Math.max(1, g.song), 'standings'))}
              {chip(g.phase === 'finale', 'Finale', () => go('finale'))}
            </Row>
            <Row label="Nummer">
              {chip(false, '◀', () => goSong(-1), !inGame || g.song === 0)}
              <span className="dm-now">{inGame ? `${code(g.song)} · ${g.song + 1}/${g.songCount}` : '–'}</span>
              {chip(false, '▶', () => goSong(1), !inGame || g.song === g.songCount - 1)}
              {chip(false, 'Volgende stap ▸', () => {
                advance()
                setOpen(false)
              })}
            </Row>
            <Row label="Simuleer">
              {chip(false, '✓ Goed', () => {
                simulate(true)
                setOpen(false)
              })}
              {chip(false, '✕ Fout', () => {
                simulate(false)
                setOpen(false)
              })}
              {chip(false, 'Gelijkspel', () => {
                dispatch({ type: 'goto', phase: 'finale', prefill: true })
                dispatch({ type: 'forceTie' })
                dispatch({ type: 'replay' })
                setOpen(false)
              })}
            </Row>
            {demo && (
            <Row label="Quiz">
              {[10, 15].map((n) => chip(g.songCount === n, `${n} nummers`, () => dispatch({ type: 'reset', songCount: n })))}
            </Row>
            )}
            <Row label="Opties">
              {chip(false, '↻ Animatie', () => {
                dispatch({ type: 'replay' })
                setOpen(false)
              })}
              {chip(g.autoplay, 'Organisatie automatisch', () => dispatch({ type: 'set', patch: { autoplay: !g.autoplay } }))}
              {chip(g.sound, 'Geluid', () => dispatch({ type: 'set', patch: { sound: !g.sound } }))}
            </Row>
            {demo && (
            <Row label="Muziek">
              <label className="dm-file">
                <input
                  type="file"
                  accept=".m4a,.mp3,.wav,audio/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    if (f) setUserFile(await audio.loadUserFile(f))
                  }}
                />
                Eigen bestand voor nummer 1
              </label>
            </Row>
            )}
            <p className="dm-help">“Simuleer” werkt op het huidige moment: antwoord (fase 1), oordeel van de organisatie (onthulling) of tijdlijnplaatsing.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

function Row({ label, children }) {
  return (
    <div className="dm-row">
      <span>{label}</span>
      <div className="dm-chips">{children}</div>
    </div>
  )
}
