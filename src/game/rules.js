// Definitieve spelregels van de Jukebox-quiz (zuivere functies, zonder UI).
//
// Verloop: wachtkamer → opening → fase 1 (introquiz, alle nummers) → overgang →
// fase 2 (per nummer: onthulling, persoonlijke resultaten, tijdlijn, jaartal; tussenstand na
// elke 5 nummers) → finale (eindstand).
// Punten: artiest 1, titel 1, juiste tijdlijnpositie 1 (max. 3 per nummer).
import { TEAMS, correctSlot, placementCorrect, rng, sampleAnswers, songsFor, suggest } from '../demo/data.js'

export { TEAMS }
export const PHASES = ['lobby', 'opening', 'intro', 'transition', 'reveal', 'finale']
export const STEPS = {
  lobby: ['idle'],
  opening: ['dark', 'boot', 'banner'],
  intro: ['select', 'answer', 'done'],
  transition: ['build', 'ready'],
  reveal: ['select', 'reveal', 'verdict', 'place', 'result', 'standings'],
  finale: ['show'],
}
export const MAX_TEAMS = 4
/** Maximale lengte van een teamnaam. */
export const MAX_NAME = 24

/** Teamnaam opschonen; null als hij leeg is of al door een ander team gebruikt wordt. */
export function cleanTeamName(g, team, name) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME)
  if (!n) return null
  if (teamsOf(g).some((t) => t.id !== team && t.name.toLowerCase() === n.toLowerCase())) return null
  return n
}

export const MIN_SONGS = 10
export const MAX_SONGS = 15
const EMPTY = { artist: '', title: '', submitted: false }

/**
 * Nieuw spel. Zonder `songs` worden de demonummers gebruikt; met `songs` (uit de
 * voorbereiding) speelt de echte quiz. `teams` = [{ id, name }] (1 t/m 4, id = 0..n-1);
 * standaard de vier demoteams.
 */
export function initialGame(songCount = 10, keep = {}, custom = null, teams = null) {
  const songs = custom ?? songsFor(songCount)
  songCount = songs.length
  const T = makeTeams(teams ?? keep.teams ?? TEAMS)
  return {
    live: false, // true = echte teams (multiplayer): geen gesimuleerde antwoorden
    view: 'team',
    myTeam: 0,
    autoplay: false,
    sound: true,
    ...keep,
    teams: T,
    songCount,
    songs,
    custom: !!custom,
    notice: null,
    phase: 'lobby',
    step: 'idle',
    song: 0,
    nonce: 0,
    joined: 0,
    online: [], // verbonden teams (multiplayer)
    sample: sampleAnswers(songs), // voorbeeldantwoorden van de gesimuleerde teams
    answers: songs.map(() => T.map(() => ({ ...EMPTY }))), // [nummer][team]
    judge: songs.map(() => T.map(() => ({ artist: null, title: null }))), // oordeel organisatie
    place: songs.map(() => T.map(() => null)), // [nummer][team] = { slot } (na bevestigen vergrendeld)
    confirmed: [], // teams die de huidige stap hebben bevestigd
  }
}

export const songsOf = (g) => g.songs

/** Teams normaliseren: 1 t/m 4, id = positie, naam ingevuld. */
export function makeTeams(list) {
  const src = (list?.length ? list : TEAMS).slice(0, MAX_TEAMS)
  return src.map((t, i) => ({ id: i, name: String(t?.name ?? '').trim() || `Team ${i + 1}` }))
}
export const teamsOf = (g) => g.teams ?? TEAMS

/**
 * Teams die bij het huidige nummer klaar zijn: in fase 1 antwoord ingeleverd, bij de tijdlijn
 * keuze vergrendeld. Afgeleid uit de vaste spelgegevens (niet uit een tijdelijke lijst), zodat
 * het ook klopt na herverbinden of als berichten in een andere volgorde binnenkomen.
 */
export function doneTeams(g) {
  const T = teamsOf(g)
  if (g.phase === 'intro') return T.filter((t) => g.answers[g.song]?.[t.id]?.submitted).map((t) => t.id)
  if (g.phase === 'reveal' && (g.step === 'place' || g.step === 'result')) return g.song === 0 ? T.map((t) => t.id) : T.filter((t) => g.place[g.song]?.[t.id]?.locked).map((t) => t.id)
  return g.confirmed
}
export const allDone = (g) => doneTeams(g).length === teamsOf(g).length
export const isLast = (g) => g.song === g.songCount - 1
export const stepIndex = (g) => STEPS[g.phase]?.indexOf(g.step) ?? -1

// ───────────────────────── Beoordeling ─────────────────────────
/** Automatische suggestie (exact of kleine schrijffout). Alleen een hulpmiddel. */
export function suggestionOf(g, s, t, field) {
  const a = g.answers[s][t][field]
  return !!a.trim() && suggest(a, songsOf(g)[s][field])
}

/** Oordeel 'half goed' (bijv. één van twee artiesten): een half punt. */
export const HALF = 0.5

/** Punten tonen met een halve: 2.5 → "2½", 0.5 → "½". */
export const fmtPoints = (n) => (Number.isInteger(n) ? String(n) : `${Math.floor(n) || ''}½`)

/**
 * Oordeel over artiest of titel (true = goed, HALF = half goed, false = fout). Alleen het oordeel van de organisatie telt; een antwoord
 * dat nog niet beoordeeld is levert nooit stilzwijgend punten op.
 */
export function verdictOf(g, s, t, field) {
  const j = g.judge[s][t][field]
  if (j !== null) {
    const points = j === true ? 1 : j === HALF ? 0.5 : 0
    return { ok: points === 1, half: points === 0.5, points, auto: false, pending: false }
  }
  return { ok: false, half: false, points: 0, auto: true, pending: true, suggestion: suggestionOf(g, s, t, field) }
}

/** Nog te beoordelen antwoorden per nummer (tot en met nummer `upTo`). */
export function openJudgements(g, upTo = g.songCount - 1) {
  const out = []
  for (let s = 0; s <= upTo && s < g.songCount; s++) {
    let n = 0
    teamsOf(g).forEach((_, t) => ['artist', 'title'].forEach((f) => g.judge[s][t][f] === null && n++))
    if (n) out.push({ song: s, open: n })
  }
  return out
}
export const allJudged = (g) => openJudgements(g).length === 0

// ───────────────────────── Tijdlijn ─────────────────────────
/** Correcte tijdlijn vóór nummer s: nummers 0..s-1 op jaartal (gelijk jaar: speelvolgorde). */
export function timelineBefore(g, s) {
  return songsOf(g)
    .slice(0, s)
    .map((song, i) => ({ ...song, order: i }))
    .sort((a, b) => a.year - b.year || a.order - b.order)
}

/** Plaatsing van team t bij nummer s. Het eerste nummer staat automatisch goed. */
export function placementOf(g, s, t) {
  if (s === 0) return { slot: 0, ok: true, auto: true }
  const p = g.place[s][t]
  if (!p) return null
  if (p.slot == null) return { ...p, ok: false } // niet geplaatst = 0 punten
  return { ...p, ok: isCorrectSlot(timelineBefore(g, s), p.slot, songsOf(g)[s]) }
}

/** Juist als het jaartal tussen de buren past; bij gelijke jaren zijn meerdere plekken goed. */
export const isCorrectSlot = placementCorrect

/** Waar de plaat na de onthulling komt te staan: de eigen keuze als die goed was, anders de eerste juiste plek. */
export function settledSlot(timeline, song, chosen) {
  return chosen != null && isCorrectSlot(timeline, chosen, song) ? chosen : correctSlot(timeline, song)
}

// ───────────────────────── Punten ─────────────────────────
/**
 * Wat er van nummer s al onthuld is. Geen punten tijdens fase 1 en de overgang: artiest/titel
 * tellen vanaf de persoonlijke resultaten van dat nummer in fase 2, het tijdlijnpunt vanaf de
 * jaartalonthulling.
 */
export function revealedParts(g, s) {
  if (g.phase === 'finale') return { answers: true, timeline: true }
  if (g.phase !== 'reveal' || s > g.song) return { answers: false, timeline: false }
  if (s < g.song) return { answers: true, timeline: true }
  const i = stepIndex(g)
  return { answers: i >= STEPS.reveal.indexOf('verdict'), timeline: i >= STEPS.reveal.indexOf('result') }
}

/** Tussenstand in fase 2 na elke 5 nummers (niet na het laatste: dan volgt de eindstand). */
export const standingsAfter = (g, s) => (s + 1) % 5 === 0 && s < g.songCount - 1

/** Punten (artiest, titel, tijdlijn) sinds de vorige tussenstand: de "+" in de tussenstand. */
export function gainSince(g, s, t) {
  let n = 0
  for (let k = s; k >= 0 && (k === s || !standingsAfter(g, k)); k--) n += songPoints(g, k, t).total
  return n
}

/** Punten per team, alleen over wat al onthuld is. */
export function scores(g) {
  const res = teamsOf(g).map(() => ({ total: 0, artist: 0, title: 0, timeline: 0 }))
  for (let s = 0; s < g.songCount; s++) {
    const r = revealedParts(g, s)
    if (!r.answers && !r.timeline) continue
    teamsOf(g).forEach((_, t) => {
      if (r.answers) {
        res[t].artist += verdictOf(g, s, t, 'artist').points
        res[t].title += verdictOf(g, s, t, 'title').points
      }
      if (r.timeline && placementOf(g, s, t)?.ok) res[t].timeline++
    })
  }
  res.forEach((r) => (r.total = r.artist + r.title + r.timeline))
  return res
}

/** Punten van één nummer (voor de animaties): artiest, titel, tijdlijn. */
export function songPoints(g, s, t) {
  const a = verdictOf(g, s, t, 'artist').points
  const ti = verdictOf(g, s, t, 'title').points
  const p = placementOf(g, s, t)?.ok ? 1 : 0
  return { artist: a, title: ti, timeline: p, total: a + ti + p }
}

export const maxScore = (songCount) => songCount * 3

/** Rangorde met gedeelde plaatsen: gelijke stand = zelfde plaats (1, 1, 3, 4). */
export function ranking(totals, teams = TEAMS) {
  const rows = teams.map((t) => ({ ...t, total: totals[t.id] })).sort((a, b) => b.total - a.total || a.id - b.id)
  return rows.map((r) => ({ ...r, rank: 1 + rows.filter((o) => o.total > r.total).length }))
}

// ───────────────────────── Simulatie (demo) ─────────────────────────
/** Gesimuleerde tijdlijnkeuze van een ander team (meestal goed, soms mis). */
export function simulatedPlacement(g, s, t) {
  const songs = songsOf(g)
  const tl = timelineBefore(g, s)
  const r = rng(songs[s].seed * 13 + t * 101)
  r() // eerste waarden van de generator lijken bij naburige zaadjes op elkaar
  r()
  r()
  const good = correctSlot(tl, songs[s])
  if (r() < 0.75 - t * 0.08) return good
  const wrong = Array.from({ length: tl.length + 1 }, (_, i) => i).filter((i) => !isCorrectSlot(tl, i, songs[s]))
  return wrong.length ? wrong[Math.floor(r() * wrong.length)] : good
}

/** Een foute plek (voor 'simuleer fout'); bij een lege tijdlijn bestaat die niet. */
export function wrongSlot(g, s) {
  const tl = timelineBefore(g, s)
  const song = songsOf(g)[s]
  for (let i = 0; i <= tl.length; i++) if (!isCorrectSlot(tl, i, song)) return i
  return null
}

// ───────────────────────── Reducer ─────────────────────────
export function reducer(g, a) {
  switch (a.type) {
    case 'set':
      return { ...g, ...a.patch }
    case 'goto': {
      // Fase 2 begint pas als de organisatie alle antwoorden heeft beoordeeld
      if (a.phase === 'reveal' && !a.prefill && g.phase !== 'reveal' && !allJudged(g)) return { ...g, notice: { kind: 'judge', at: Date.now() } }
      const next = { ...g, phase: a.phase, song: a.song ?? 0, step: a.step ?? STEPS[a.phase][0], nonce: g.nonce + 1, confirmed: [], notice: null }
      if (a.phase === 'lobby') next.joined = 0
      // Demo-sprong: alles vóór dit punt invullen alsof het gespeeld is
      if (a.prefill) prefill(next)
      return next
    }
    case 'step':
      return { ...g, step: a.step, confirmed: a.keepConfirmed ? g.confirmed : [] }
    case 'replay':
      return { ...g, nonce: g.nonce + 1 }
    case 'join':
      return { ...g, joined: Math.min(teamsOf(g).length, a.n) }
    case 'confirm':
      return g.confirmed.includes(a.team) ? g : { ...g, confirmed: [...g.confirmed, a.team] }
    case 'draft': {
      if (g.answers[a.song][a.team].submitted) return g
      return setAnswer(g, a.song, a.team, { [a.field]: a.value })
    }
    case 'submit': {
      // Lege velden zijn toegestaan ("weet ik niet"); na bevestigen ligt het antwoord vast.
      // echte teams (live) en het eigen demoteam leveren in wat er staat; gesimuleerde teams hun voorbeeldantwoord
      const filled = a.values ?? (g.live || a.team === g.myTeam ? {} : g.sample[a.song][a.team])
      const next = setAnswer(g, a.song, a.team, { artist: filled.artist ?? g.answers[a.song][a.team].artist, title: filled.title ?? g.answers[a.song][a.team].title, submitted: true })
      return reducer(next, { type: 'confirm', team: a.team })
    }
    case 'judge': {
      const judge = g.judge.map((row) => row.map((c) => ({ ...c })))
      judge[a.song][a.team][a.field] = a.value
      return { ...g, judge }
    }
    case 'judgeAll': {
      const judge = g.judge.map((row) => row.map((c) => ({ ...c })))
      teamsOf(g).forEach((_, t) =>
        ['artist', 'title'].forEach((f) => {
          if (judge[a.song][t][f] === null) judge[a.song][t][f] = suggestionOf(g, a.song, t, f)
        }),
      )
      return { ...g, judge }
    }
    case 'place': {
      if (g.place[a.song][a.team]?.locked) return g
      const place = g.place.map((row) => row.slice())
      place[a.song][a.team] = { slot: a.slot, locked: !!a.lock }
      const next = { ...g, place }
      return a.lock ? reducer(next, { type: 'confirm', team: a.team }) : next
    }
    case 'forceTie':
      return forceTie(g)
    case 'name': {
      // Teamnaam, door het team zelf gekozen; alleen in de wachtkamer (gecontroleerd in teamAction)
      if (g.phase !== 'lobby' || !teamsOf(g)[a.team]) return g
      return { ...g, teams: teamsOf(g).map((t) => (t.id === a.team ? { ...t, name: a.name } : t)) }
    }
    case 'reset':
      return initialGame(a.songCount ?? g.songCount, { view: g.view, myTeam: g.myTeam, autoplay: g.autoplay, sound: g.sound, live: g.live, online: g.online }, a.songs ?? (g.custom ? g.songs : null), a.teams ?? g.teams)
    default:
      return g
  }
}

function setAnswer(g, s, t, patch) {
  const answers = g.answers.map((row) => row.slice())
  answers[s][t] = { ...answers[s][t], ...patch }
  return { ...g, answers }
}

/** Demo: antwoorden en tijdlijnkeuzes vóór het huidige punt invullen (voorbeeldantwoorden). */
function prefill(g) {
  const upTo = g.phase === 'intro' ? g.song : g.songCount // in fase 2 en finale: hele introquiz gespeeld
  g.answers = g.answers.map((row, s) => row.map((a, t) => (s < upTo && !a.submitted ? { ...g.sample[s][t], submitted: true } : a)))
  // de organisatie heeft de gespeelde nummers beoordeeld (volgens de suggestie)
  g.judge = g.judge.map((row, s) => row.map((j, t) => (s < upTo ? { artist: j.artist ?? suggestionOf(g, s, t, 'artist'), title: j.title ?? suggestionOf(g, s, t, 'title') } : j)))
  if (g.phase === 'reveal' || g.phase === 'finale') {
    const until = g.phase === 'finale' ? g.songCount : g.song + (STEPS.reveal.indexOf(g.step) >= STEPS.reveal.indexOf('result') ? 1 : 0)
    g.place = g.place.map((row) => row.slice())
    for (let s = 1; s < until; s++) teamsOf(g).forEach((_, t) => (g.place[s][t] ??= { slot: simulatedPlacement(g, s, t), locked: true }))
  }
}

/**
 * Demo: maak een gelijke eerste plaats door oordelen van de koploper bij te stellen
 * (zoals de organisatie dat zou doen). Werkt op de eindstand.
 */
export function forceTie(g) {
  const fin = { ...g, phase: 'finale' }
  prefill(fin)
  let next = { ...g, answers: fin.answers, place: fin.place }
  const totals = () => scores({ ...next, phase: 'finale' }).map((r) => r.total)
  const order = ranking(totals(), teamsOf(g))
  const [a, b] = order
  let diff = a.total - b.total
  for (let s = g.songCount - 1; s >= 0 && diff > 0; s--) {
    for (const f of ['title', 'artist']) {
      const pts = verdictOf(next, s, a.id, f).points
      if (diff > 0 && pts > 0) {
        next = reducer(next, { type: 'judge', song: s, team: a.id, field: f, value: false })
        diff -= pts
      }
    }
  }
  return next
}
