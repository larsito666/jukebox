// Wat een team (telefoon) van de spelstatus te zien krijgt, en welke acties een team mag doen.
//
// De organisatie (computer) is leidend: zij houdt de volledige spelstatus bij met de reducer uit
// rules.js. Een telefoon krijgt alleen een gefilterde kopie (`teamView`) en stuurt acties terug
// die de organisatie eerst controleert (`teamAction`). Zo bestaat er maar één versie van de
// spelregels, ook straks met Supabase.
//
// Nooit naar een telefoon: muziekbestanden of fragmenten, titels/artiesten van nummers die nog
// niet onthuld zijn, verborgen jaartallen, antwoorden van andere teams en oordelen of
// tijdlijnkeuzes die nog niet onthuld zijn.
import { STEPS, cleanTeamName, revealedParts, stepIndex } from './rules.js'

const BLANK_JUDGE = { artist: null, title: null }
const MAX_TEXT = 120

/** Wat er van nummer s al bekend is voor de teams: artiest/titel en jaartal. */
export function songKnowledge(g, s) {
  if (g.phase === 'finale') return { title: true, year: true }
  if (g.phase !== 'reveal' || s > g.song) return { title: false, year: false }
  if (s < g.song) return { title: true, year: true }
  const i = stepIndex(g)
  return { title: i >= STEPS.reveal.indexOf('reveal'), year: i >= STEPS.reveal.indexOf('result') }
}

/**
 * Gefilterde spelstatus voor team `team`. `extra.covers[i]` = kleine afbeelding (data-URL) van
 * de hoes, alleen meegestuurd zodra het nummer onthuld is.
 */
export function teamView(g, team, extra = {}) {
  const songs = g.songs.map((s, i) => {
    const k = songKnowledge(g, i)
    return {
      id: s.id,
      color: s.color,
      seed: s.seed,
      artist: k.title ? s.artist : '',
      title: k.title ? s.title : '',
      year: k.year ? s.year : null,
      ...(k.title && extra.covers?.[i] ? { coverUrl: extra.covers[i] } : {}),
    }
  })
  return {
    live: true,
    view: 'team',
    myTeam: team,
    autoplay: false,
    sound: false,
    teams: g.teams,
    online: g.online,
    songCount: g.songCount,
    songs,
    custom: true,
    notice: null,
    phase: g.phase,
    step: g.step,
    song: g.song,
    nonce: g.nonce,
    joined: g.joined,
    sample: null,
    confirmed: g.confirmed,
    // eigen antwoorden volledig; van andere teams alleen óf ze ingeleverd hebben
    answers: g.answers.map((row) => row.map((a, t) => (t === team ? { ...a } : { artist: '', title: '', submitted: a.submitted }))),
    // oordelen pas zodra ze in fase 2 onthuld zijn (dan voor alle teams: nodig voor de stand)
    judge: g.judge.map((row, s) => (revealedParts(g, s).answers ? row.map((j) => ({ ...j })) : row.map(() => ({ ...BLANK_JUDGE })))),
    // tijdlijnkeuzes van andere teams pas na de jaartalonthulling
    place: g.place.map((row, s) => (revealedParts(g, s).timeline ? row.slice() : row.map((p, t) => (t === team ? p : null)))),
  }
}

const text = (v) => String(v ?? '').slice(0, MAX_TEXT)

/**
 * Controleer een actie van een team. Geeft de toegestane actie terug (altijd voor het eigen
 * team) of null. Alleen: teamnaam in de wachtkamer, antwoord typen/inleveren in fase 1 en de tijdlijn in fase 2, steeds
 * voor het huidige nummer en het juiste spelmoment.
 */
export function teamAction(g, team, a) {
  if (!a || !Number.isInteger(team) || team < 0 || team >= g.teams.length) return null
  if (a.type === 'name') {
    // Eigen teamnaam kiezen: alleen in de wachtkamer, niet leeg, niet gelijk aan een ander team
    if (g.phase !== 'lobby') return null
    const name = cleanTeamName(g, team, a.name)
    return name ? { type: 'name', team, name } : null
  }
  if (a.song !== g.song) return null
  const s = g.song
  if (a.type === 'draft' || a.type === 'submit') {
    if (g.phase !== 'intro' || g.step !== 'answer') return null
    if (g.answers[s]?.[team]?.submitted) return null // al ingeleverd: niets meer wijzigen (ook geen dubbele bevestiging)
    if (a.type === 'draft') {
      if (a.field !== 'artist' && a.field !== 'title') return null
      return { type: 'draft', song: s, team, field: a.field, value: text(a.value) }
    }
    const values = a.values ? { artist: text(a.values.artist), title: text(a.values.title) } : undefined
    return { type: 'submit', song: s, team, values }
  }
  if (a.type === 'place') {
    if (g.phase !== 'reveal' || g.step !== 'place' || s === 0) return null
    if (g.place[s]?.[team]?.locked) return null // al bevestigd
    const slot = a.slot == null ? null : Number(a.slot)
    if (slot != null && (!Number.isInteger(slot) || slot < 0 || slot > s)) return null
    return { type: 'place', song: s, team, slot, lock: !!a.lock }
  }
  return null
}

const ORDER = ['lobby', 'opening', 'intro', 'transition', 'reveal', 'finale']
const at = (phase, song, step) => [ORDER.indexOf(phase), song, STEPS[phase]?.indexOf(step) ?? 0]
const before = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]

/**
 * Kan een (nu geweigerde) actie later wél gelden? Ja als de organisatie nog vóór het moment
 * zit waarvoor de actie bedoeld is, bijv. na hervatten vanaf een iets oudere opslag terwijl
 * de telefoon de volgende stap al zag. Zulke acties houdt de organisatie vast i.p.v. ze weg te gooien.
 */
export function actionLater(g, a) {
  if (!a || !Number.isInteger(a.song) || a.song < 0 || a.song >= g.songCount) return false
  const now = at(g.phase, g.song, g.step)
  if (a.type === 'draft' || a.type === 'submit') return before(now, at('intro', a.song, 'answer')) < 0
  if (a.type === 'place') return a.song > 0 && before(now, at('reveal', a.song, 'place')) < 0
  return false
}
