// Spelstatus van de demo (één browser simuleert organisatie + vier teams).
import { TEAMS, correctSlot, placementCorrect, rng, sampleAnswers, songsFor, suggest } from './data.js'

export const INTRO_STEPS = ['select', 'play', 'done']
export const REVEAL_STEPS = ['interlude', 'select', 'reveal', 'verdict', 'place', 'result', 'standings']

export function initialState(songCount = 10, keep = {}) {
  const songs = songsFor(songCount)
  const answers = sampleAnswers(songs)
  return {
    view: 'team',
    myTeam: 0,
    autoplay: true,
    sound: true,
    ...keep,
    songCount,
    phase: 'lobby',
    song: 0,
    step: 'idle',
    nonce: 0,
    joined: 0,
    answers, // [song][team] {artist,title,submitted,at}
    mine: songs.map(() => ({ artist: '', title: '', submitted: false })), // eigen antwoorden (team in beeld)
    judge: songs.map(() => TEAMS.map(() => ({ artist: null, title: null }))), // oordeel organisatie
    place: songs.map(() => TEAMS.map(() => null)), // {slot}
    confirmed: [], // teams die de huidige stap hebben bevestigd
  }
}

/** Antwoord van team t op nummer s (eigen team = handmatig ingevuld, anders voorbeeld). */
export function answerOf(state, s, t) {
  if (t === state.myTeam) {
    const m = state.mine[s]
    if (m.submitted) return m
    // Bij vooruitspringen via het demomenu: voorbeeldantwoord gebruiken
    return state.phase === 'intro' && s >= state.song ? m : { ...state.answers[s][t], sample: true }
  }
  return state.answers[s][t]
}

/** Definitief oordeel: organisatie beslist; zonder oordeel geldt de automatische suggestie. */
export function verdictOf(state, s, t, field) {
  const j = state.judge[s][t][field]
  if (j !== null) return { ok: j, auto: false }
  const songs = songsFor(state.songCount)
  return { ok: suggest(answerOf(state, s, t)[field], songs[s][field]), auto: true }
}

/** Correcte tijdlijn vóór nummer s (nummers 0..s-1, gesorteerd op jaar). */
export function timelineBefore(state, s) {
  return songsFor(state.songCount)
    .slice(0, s)
    .sort((a, b) => a.year - b.year)
}

export function placementOf(state, s, t) {
  if (s === 0) return { slot: 0, ok: true, auto: true }
  const p = state.place[s][t]
  if (!p) return null
  const song = songsFor(state.songCount)[s]
  return { ...p, ok: placementCorrect(timelineBefore(state, s), p.slot, song) }
}

const stepRank = (step) => REVEAL_STEPS.indexOf(step)

/** Punten per team, alleen voor wat al onthuld is. Geen punten tijdens de introquiz. */
export function scores(state) {
  const res = TEAMS.map(() => ({ total: 0, artist: 0, title: 0, timeline: 0 }))
  if (state.phase !== 'reveal' && state.phase !== 'finale') return res
  const last = state.phase === 'finale' ? state.songCount - 1 : state.song
  for (let s = 0; s <= last; s++) {
    const done = s < last || state.phase === 'finale'
    const showAnswers = done || stepRank(state.step) >= stepRank('verdict')
    const showPlace = done || stepRank(state.step) >= stepRank('result')
    TEAMS.forEach((t, ti) => {
      if (showAnswers) {
        if (verdictOf(state, s, ti, 'artist').ok) res[ti].artist++
        if (verdictOf(state, s, ti, 'title').ok) res[ti].title++
      }
      if (showPlace && placementOf(state, s, ti)?.ok) res[ti].timeline++
    })
  }
  res.forEach((r) => (r.total = r.artist + r.title + r.timeline))
  return res
}

/** Gesimuleerde tijdlijnkeuze van een ander team. */
export function simulatedPlacement(state, s, t) {
  const songs = songsFor(state.songCount)
  const tl = timelineBefore(state, s)
  const r = rng(songs[s].seed * 13 + t * 101)
  const good = correctSlot(tl, songs[s])
  if (r() < 0.75 - t * 0.08) return good
  const options = Array.from({ length: tl.length + 1 }, (_, i) => i).filter((i) => !placementCorrect(tl, i, songs[s]))
  return options.length ? options[Math.floor(r() * options.length)] : good
}

export function reducer(state, a) {
  switch (a.type) {
    case 'set':
      return { ...state, ...a.patch }
    case 'goto': {
      const next = { ...state, phase: a.phase, song: a.song ?? 0, step: a.step, nonce: state.nonce + 1, confirmed: [] }
      if (a.phase === 'reveal' && a.prefill) prefillUntil(next, a.song ?? 0)
      if (a.phase === 'finale') prefillUntil(next, state.songCount)
      if (a.phase === 'lobby') next.joined = 0
      // Introquiz (opnieuw) vanaf nummer s: eigen antwoorden vanaf daar wissen
      if (a.phase === 'intro')
        next.mine = state.mine.map((m, i) => (i >= (a.song ?? 0) ? { artist: '', title: '', submitted: false } : m))
      return next
    }
    case 'step':
      return { ...state, step: a.step, confirmed: a.keepConfirmed ? state.confirmed : [] }
    case 'replay':
      return { ...state, nonce: state.nonce + 1 }
    case 'join':
      return { ...state, joined: Math.min(TEAMS.length, a.n) }
    case 'confirm':
      return state.confirmed.includes(a.team) ? state : { ...state, confirmed: [...state.confirmed, a.team] }
    case 'draft': {
      const mine = state.mine.slice()
      mine[a.song] = { ...mine[a.song], [a.field]: a.value }
      return { ...state, mine }
    }
    case 'submitMine': {
      const mine = state.mine.slice()
      mine[a.song] = { ...mine[a.song], submitted: true }
      return { ...reducer(state, { type: 'confirm', team: state.myTeam }), mine }
    }
    case 'judge': {
      const judge = state.judge.map((row) => row.map((c) => ({ ...c })))
      judge[a.song][a.team][a.field] = a.value
      return { ...state, judge }
    }
    case 'judgeAll': {
      const judge = state.judge.map((row) => row.map((c) => ({ ...c })))
      TEAMS.forEach((_, t) =>
        ['artist', 'title'].forEach((f) => {
          if (judge[a.song][t][f] === null) judge[a.song][t][f] = verdictOf(state, a.song, t, f).ok
        }),
      )
      return { ...state, judge }
    }
    case 'place': {
      const place = state.place.map((row) => row.slice())
      place[a.song][a.team] = { slot: a.slot }
      return { ...state, place }
    }
    case 'reset':
      return initialState(a.songCount ?? state.songCount, {
        view: state.view,
        myTeam: state.myTeam,
        autoplay: state.autoplay,
        sound: state.sound,
      })
    default:
      return state
  }
}

/** Demo: alles vóór nummer s invullen alsof het gespeeld is (voor tijdlijnlengtes). */
function prefillUntil(state, s) {
  state.mine = state.mine.map((m, i) => (m.submitted ? m : { ...state.answers[i][state.myTeam], submitted: true }))
  state.place = state.place.map((row) => row.slice())
  for (let i = 1; i < s; i++) {
    TEAMS.forEach((_, t) => {
      if (!state.place[i][t]) state.place[i][t] = { slot: simulatedPlacement(state, i, t) }
    })
  }
}
