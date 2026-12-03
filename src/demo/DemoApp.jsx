// Visuele spel-demo (fase 2). Eén browser simuleert de organisatie en vier teams.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import '@fontsource/monoton'
import '@fontsource/pacifico'
import '@fontsource/bebas-neue'
import '@fontsource/special-elite'
import './demo.css'
import Jukebox, { slotCode } from './Jukebox.jsx'
import { TEAMS, songsFor } from './data.js'
import { initialState, reducer, REVEAL_STEPS, simulatedPlacement, timelineBefore } from './state.js'
import { audio } from './audio.js'
import { jukeboxScale, useRecordSequence, useViewport } from './hooks.js'
import { AnswerPanel, Hud, Interlude, Lobby, OpeningOverlay, RevealCard, Standings, Verdict, Waiting } from './screens.jsx'
import Timeline from './Timeline.jsx'
import Organizer from './Organizer.jsx'
import Finale from './Finale.jsx'
import DemoMenu from './DemoMenu.jsx'

export default function DemoApp() {
  const [state, dispatch] = useReducer(reducer, 10, initialState)
  const vp = useViewport()
  const songs = useMemo(() => songsFor(state.songCount), [state.songCount])
  const song = songs[state.song]
  const [started, setStarted] = useState(false)
  const [userFile, setUserFile] = useState(null)
  const [draftSlot, setDraftSlot] = useState(0)
  const { phase, step } = state
  if (import.meta.env.DEV) window.__demoState = state

  // ───── Mechaniek: nieuwe plaat bij elke 'select' ─────
  const runKey =
    (phase === 'intro' || phase === 'reveal') && step !== 'interlude' && started ? `${phase}-${state.song}-${state.nonce}` : null
  const stepRef = useRef(step)
  stepRef.current = step
  const onPlay = useCallback(() => {
    // Alleen doorschakelen als we nog bij 'plaat kiezen' staan (niet na een sprong via het demomenu)
    if (stepRef.current !== 'select') return
    if (phase === 'intro') {
      dispatch({ type: 'step', step: 'play', keepConfirmed: true })
      audio.playSong(song, 'intro', 9)
    } else if (phase === 'reveal') {
      dispatch({ type: 'step', step: 'reveal' })
      audio.play('cymbal')
      audio.playSong(song, 'chorus', 14)
    }
  }, [phase, song])
  const seq = useRecordSequence(runKey, state.song, { onPlay, drumroll: phase === 'reveal' })

  // ───── Regie: automatische stappen en gesimuleerde teams ─────
  const advance = useAdvance(state, dispatch, songs, draftSlot)
  const autoplay = state.autoplay
  // Tijden worden gerekend vanaf het begin van de huidige stap, zodat herberekening
  // (bijv. als een team bevestigt) geplande gebeurtenissen niet uitstelt.
  const stepKey = `${phase}|${step}|${state.song}|${state.nonce}`
  const stepT0 = useRef({ key: null, t: 0 })
  if (stepT0.current.key !== stepKey) stepT0.current = { key: stepKey, t: performance.now() }
  useEffect(() => {
    if (!started) return
    const timers = []
    const t0 = stepT0.current.t
    const at = (ms, fn) => timers.push(setTimeout(fn, Math.max(0, ms - (performance.now() - t0))))
    const after = (ms, fn) => timers.push(setTimeout(fn, ms))
    const others = TEAMS.map((t) => t.id).filter((t) => t !== state.myTeam)

    if (phase === 'lobby') {
      for (let i = state.joined; i < TEAMS.length; i++) at(700 + i * 900, () => {
        dispatch({ type: 'join', n: i + 1 })
        audio.play('buzz')
      })
      if (state.joined === TEAMS.length && autoplay) at(7000, advance)
    }
    if (phase === 'opening') {
      if (step === 'dark') at(900, () => dispatch({ type: 'step', step: 'boot' }))
      if (step === 'boot') {
        audio.play('power')
        ;[0.6, 0.9, 1.2, 1.6, 2.3, 2.9].forEach((s) => audio.play('buzz', s))
        at(4100, () => dispatch({ type: 'step', step: 'banner' }))
      }
      if (step === 'banner') {
        audio.play('stinger')
        at(2900, () => dispatch({ type: 'goto', phase: 'intro', song: 0, step: 'select' }))
      }
    }
    if (phase === 'intro' && step === 'play') {
      others.forEach((t) => {
        if (!state.confirmed.includes(t)) at(2500 + state.answers[state.song][t].at * 1400, () => dispatch({ type: 'confirm', team: t }))
      })
      if (state.confirmed.length === TEAMS.length) after(900, () => dispatch({ type: 'step', step: 'done', keepConfirmed: true }))
    }
    if (phase === 'intro' && step === 'done' && autoplay) at(2600, advance)
    if (phase === 'reveal') {
      if (step === 'interlude') {
        audio.play('stinger', 0.4)
        at(4200, () => dispatch({ type: 'step', step: 'select' }))
      }
      if (step === 'reveal') at(3400, () => dispatch({ type: 'step', step: 'verdict' }))
      if (step === 'verdict') at(4200, () => dispatch({ type: 'step', step: state.song === 0 ? 'result' : 'place' }))
      if (step === 'place') {
        others.forEach((t, i) => {
          if (!state.confirmed.includes(t))
            at(1800 + i * 1300 + (state.song % 3) * 400, () => {
              dispatch({ type: 'place', song: state.song, team: t, slot: simulatedPlacement(state, state.song, t) })
              dispatch({ type: 'confirm', team: t })
            })
        })
        if (state.confirmed.length === TEAMS.length) after(900, () => dispatch({ type: 'step', step: 'result' }))
      }
      if (step === 'result' && autoplay) at(5200, advance)
      if (step === 'standings' && autoplay) at(5200, advance)
    }
    return () => timers.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, phase, step, state.song, state.nonce, state.confirmed.length, state.joined, autoplay, state.myTeam])

  // Startpositie van de nieuwe plaat op de tijdlijn: in het midden
  useEffect(() => {
    if (phase === 'reveal' && step === 'place') setDraftSlot(Math.floor(state.song / 2))
  }, [phase, step, state.song])

  // Muziek stoppen buiten de spelmomenten
  useEffect(() => {
    if (phase === 'lobby' || phase === 'opening' || phase === 'finale' || step === 'standings') audio.stopMusic(0.6)
  }, [phase, step])

  useEffect(() => audio.setEnabled(state.sound), [state.sound])

  // ───── Jukebox-weergave ─────
  const revealedUpTo = phase === 'finale' ? songs.length : phase === 'reveal' ? state.song + (REVEAL_STEPS.indexOf(step) >= 2 ? 1 : 0) : 0
  const strips = songs.map((s, i) => ({
    code: slotCode(i),
    text: i < revealedUpTo ? s.artist : '',
    state:
      (phase === 'intro' || phase === 'reveal') && i === state.song
        ? 'active'
        : i < revealedUpTo
          ? 'revealed'
          : phase === 'intro' && i < state.song
            ? 'done'
            : 'idle',
  }))
  const coverUrl = song.id === 0 && phase === 'reveal' && revealedUpTo > state.song ? userFile?.meta?.coverUrl : null
  const power =
    !started ? 'standby' : phase === 'lobby' ? 'standby' : phase === 'opening' ? (step === 'dark' ? 'off' : step === 'boot' ? 'booting' : 'on') : phase === 'finale' ? 'party' : 'on'

  const mode = jukeboxMode(state)
  const scale = jukeboxScale(mode, vp)
  const jukebox = (
    <Jukebox
      power={power}
      stage={phase === 'intro' || phase === 'reveal' ? seq.stage : 'rack'}
      slot={phase === 'intro' || phase === 'reveal' ? seq.slot : -1}
      records={songs.map((s) => ({ color: s.color }))}
      active={{ color: songs[Math.max(0, seq.slot)]?.color, text: slotCode(Math.max(0, seq.slot)), coverUrl }}
      strips={strips}
      keys={seq.keys}
      display={
        phase === 'intro' || phase === 'reveal'
          ? slotCode(state.song)
          : phase === 'lobby'
            ? `${state.joined}/4`
            : phase === 'finale'
              ? '★★'
              : '--'
      }
      getLevel={audio.level}
      scale={scale}
    />
  )

  const ctx = { state, dispatch, songs, song, advance, draftSlot, setDraftSlot, userFile, vp }

  return (
    <div className={`demo phase-${phase} step-${step} view-${state.view}`}>
      <Backdrop phase={phase} />
      {!started && (
        <CoinSlot
          onStart={async () => {
            await audio.unlock()
            audio.play('coin')
            setStarted(true)
          }}
        />
      )}
      <div className="demo-col">
        <Hud {...ctx} />
        {state.view === 'organizer' ? (
          <Organizer {...ctx} jukebox={jukebox} />
        ) : phase === 'finale' ? (
          <Finale {...ctx} jukebox={jukebox} />
        ) : (
          <TeamView {...ctx} jukebox={jukebox} mode={mode} />
        )}
      </div>
      <DemoMenu {...ctx} setUserFile={setUserFile} started={started} />
    </div>
  )
}

function jukeboxMode(state) {
  const { phase, step, view } = state
  if (view === 'organizer') return 'mini'
  if (phase === 'lobby') return 'medium'
  if (phase === 'opening' || phase === 'finale') return 'full'
  if (phase === 'intro') return step === 'select' ? 'full' : 'compact'
  if (phase === 'reveal') {
    if (step === 'interlude') return 'medium'
    if (step === 'select') return 'full'
    if (step === 'reveal') return 'compact'
    if (step === 'verdict') return 'compact'
    return 'mini'
  }
  return 'medium'
}

function TeamView(ctx) {
  const { state, jukebox } = ctx
  const { phase, step } = state
  return (
    <main className="team-view">
      <div className="jb-slot">{jukebox}</div>
      <div className="panel-area">
        {phase === 'lobby' && <Lobby {...ctx} />}
        {phase === 'opening' && <OpeningOverlay step={step} />}
        {phase === 'intro' && step !== 'select' && <IntroPanel {...ctx} />}
        {phase === 'reveal' && <RevealPanel {...ctx} />}
      </div>
    </main>
  )
}

function IntroPanel(ctx) {
  const { state } = ctx
  const mine = state.mine[state.song]
  return mine.submitted ? <Waiting key={`w${state.song}`} {...ctx} /> : <AnswerPanel key={`a${state.song}`} {...ctx} />
}

function RevealPanel(ctx) {
  const { state } = ctx
  const { step } = state
  if (step === 'interlude') return <Interlude />
  if (step === 'select') return null
  if (step === 'standings') return <Standings {...ctx} />
  return (
    <div className="reveal-stack">
      <RevealCard {...ctx} condensed={step !== 'reveal'} />
      {step === 'verdict' && <Verdict {...ctx} />}
      {(step === 'place' || step === 'result') && <Timeline {...ctx} />}
    </div>
  )
}

/** Volgende stap, zoals de organisatie die zou geven (ook gebruikt door autoplay en demomenu). */
function useAdvance(state, dispatch, songs, draftSlot) {
  const ref = useRef()
  ref.current = () => {
    const { phase, step, song } = state
    const last = songs.length - 1
    if (phase === 'lobby') return dispatch({ type: 'goto', phase: 'opening', step: 'dark' })
    if (phase === 'opening') return dispatch({ type: 'goto', phase: 'intro', song: 0, step: 'select' })
    if (phase === 'intro') {
      if (step === 'select') return dispatch({ type: 'step', step: 'play', keepConfirmed: true })
      if (step === 'play') {
        TEAMS.forEach((t) => dispatch({ type: 'confirm', team: t.id }))
        return dispatch({ type: 'step', step: 'done', keepConfirmed: true })
      }
      if (song < last) return dispatch({ type: 'goto', phase: 'intro', song: song + 1, step: 'select' })
      return dispatch({ type: 'goto', phase: 'reveal', song: 0, step: 'interlude', prefill: true })
    }
    if (phase === 'reveal') {
      if (step === 'place') {
        if (!state.place[song][state.myTeam]) dispatch({ type: 'place', song, team: state.myTeam, slot: draftSlot })
        TEAMS.forEach((t) => {
          if (t.id !== state.myTeam && !state.place[song][t.id])
            dispatch({ type: 'place', song, team: t.id, slot: simulatedPlacement(state, song, t.id) })
        })
        return dispatch({ type: 'step', step: 'result' })
      }
      if (step === 'standings') {
        if (song < last) return dispatch({ type: 'goto', phase: 'reveal', song: song + 1, step: 'select' })
        return dispatch({ type: 'goto', phase: 'finale', step: 'drum' })
      }
      if (step === 'verdict' && song === 0) return dispatch({ type: 'step', step: 'result' })
      const i = REVEAL_STEPS.indexOf(step)
      return dispatch({ type: 'step', step: REVEAL_STEPS[i + 1] })
    }
    if (phase === 'finale') return dispatch({ type: 'reset' })
  }
  return useCallback(() => ref.current(), [])
}

function Backdrop({ phase }) {
  return (
    <div className="backdrop" aria-hidden>
      <div className="bd-glow" />
      <div className="bd-spot left" />
      <div className="bd-spot right" />
      <div className="bd-floor" />
      <div className="bd-dust">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} style={{ '--x': `${(i * 53) % 100}%`, '--d': `${(i * 1.7) % 14}s`, '--t': `${12 + (i % 5) * 3}s` }} />
        ))}
      </div>
      {phase === 'finale' && <div className="bd-party" />}
    </div>
  )
}

function CoinSlot({ onStart }) {
  return (
    <button className="coin-slot" onClick={onStart}>
      <div className="coin-plate">
        <div className="coin-hole" />
        <div className="coin">
          <span>♪</span>
        </div>
      </div>
      <div className="coin-text">Tik om te starten</div>
      <div className="coin-sub">met geluid</div>
    </button>
  )
}

export { timelineBefore }
