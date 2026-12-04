import { describe, expect, it } from 'vitest'
import { HALF, TEAMS, allJudged, gainSince, standingsAfter, fmtPoints, songPoints, forceTie, initialGame, openJudgements, isCorrectSlot, placementOf, ranking, reducer, scores, settledSlot, songsOf, timelineBefore, verdictOf } from './rules.js'

const run = (g, ...actions) => actions.reduce(reducer, g)
const totals = (g) => scores(g).map((r) => r.total)

/** Speel de hele introquiz: iedereen levert in (team 0 met eigen antwoorden). */
function playIntro(g, mine = () => ({ artist: '', title: '' })) {
  for (let s = 0; s < g.songCount; s++) {
    g = run(g, { type: 'goto', phase: 'intro', song: s, step: 'answer' })
    const m = mine(s, songsOf(g)[s])
    g = run(g, { type: 'draft', song: s, team: 0, field: 'artist', value: m.artist }, { type: 'draft', song: s, team: 0, field: 'title', value: m.title }, { type: 'submit', song: s, team: 0 })
    for (const t of [1, 2, 3]) g = run(g, { type: 'submit', song: s, team: t })
  }
  return g
}

/** Organisatie neemt voor alle nummers de suggesties over. */
const judgeAll = (g) => Array.from({ length: g.songCount }, (_, s) => ({ type: 'judgeAll', song: s })).reduce(reducer, g)

describe('spelregels', () => {
  it('geen punten tijdens de introquiz en de overgang, ook niet als alles beoordeeld is', () => {
    let g = playIntro(initialGame(10), (s, song) => ({ artist: song.artist, title: song.title }))
    expect(totals(g)).toEqual([0, 0, 0, 0])
    g = judgeAll(run(g, { type: 'goto', phase: 'transition', step: 'ready' }))
    expect(totals(g)).toEqual([0, 0, 0, 0])
  })

  it('fase 2: per nummer artiest/titel bij de resultaten, het tijdlijnpunt bij het jaartal', () => {
    let g = judgeAll(playIntro(initialGame(10), (s, song) => ({ artist: song.artist, title: song.title })))
    g = run(g, { type: 'goto', phase: 'reveal', song: 0, step: 'reveal' })
    expect(totals(g)).toEqual([0, 0, 0, 0])
    g = run(g, { type: 'step', step: 'verdict' })
    expect(scores(g)[0]).toMatchObject({ artist: 1, title: 1, timeline: 0, total: 2 })
    g = run(g, { type: 'step', step: 'result' })
    expect(scores(g)[0]).toMatchObject({ timeline: 1, total: 3 }) // eerste plaat: automatisch 1 punt
  })

  it('tussenstand in fase 2 na elke 5 nummers, niet na het laatste (dan de eindstand)', () => {
    const at = (n) => Array.from({ length: n }, (_, s) => s).filter((s) => standingsAfter({ songCount: n }, s))
    expect(at(10)).toEqual([4])
    expect(at(15)).toEqual([4, 9])
    expect(at(5)).toEqual([])
    expect(at(3)).toEqual([])
  })

  it('de + in de tussenstand telt alle punten sinds de vorige stand', () => {
    let g = judgeAll(playIntro(initialGame(15)))
    g = run(g, { type: 'goto', phase: 'reveal', song: 9, step: 'standings', prefill: true })
    const pts = (from, to, t) => Array.from({ length: to - from + 1 }, (_, i) => songPoints(g, from + i, t).total).reduce((a, b) => a + b, 0)
    expect(gainSince(g, 9, 1)).toBe(pts(5, 9, 1))
    expect(gainSince(g, 4, 1)).toBe(pts(0, 4, 1))
    expect(gainSince(g, 4, 1) + gainSince(g, 9, 1)).toBe(scores(g)[1].total)
  })

  it('eerste nummer levert iedereen automatisch een tijdlijnpunt op', () => {
    const g = initialGame(10)
    TEAMS.forEach((t) => expect(placementOf(g, 0, t.id)).toMatchObject({ ok: true, auto: true }))
  })

  it('lege antwoorden zijn toegestaan en fout', () => {
    let g = initialGame(10)
    g = run(g, { type: 'goto', phase: 'intro', song: 0, step: 'answer' }, { type: 'submit', song: 0, team: 0 })
    expect(g.answers[0][0]).toMatchObject({ artist: '', title: '', submitted: true })
    expect(verdictOf(g, 0, 0, 'artist').ok).toBe(false)
  })

  it('na bevestigen ligt het antwoord vast', () => {
    let g = initialGame(10)
    g = run(g, { type: 'draft', song: 0, team: 0, field: 'artist', value: 'Comets' }, { type: 'submit', song: 0, team: 0 }, { type: 'draft', song: 0, team: 0, field: 'artist', value: 'Anders' })
    expect(g.answers[0][0].artist).toBe('Comets')
  })

  it('de organisatie heeft het laatste woord (ook tegen de suggestie in)', () => {
    let g = initialGame(10)
    g = run(g, { type: 'draft', song: 0, team: 0, field: 'artist', value: 'The Velvet Comts' }, { type: 'submit', song: 0, team: 0 })
    expect(verdictOf(g, 0, 0, 'artist')).toMatchObject({ ok: false, pending: true, suggestion: true }) // schrijffout → suggestie goed, maar nog geen punt
    g = run(g, { type: 'judge', song: 0, team: 0, field: 'artist', value: false })
    expect(verdictOf(g, 0, 0, 'artist')).toMatchObject({ ok: false, auto: false })
    g = run(g, { type: 'draft', song: 1, team: 0, field: 'title', value: 'iets heel anders' }, { type: 'submit', song: 1, team: 0 }, { type: 'judge', song: 1, team: 0, field: 'title', value: true })
    expect(verdictOf(g, 1, 0, 'title').ok).toBe(true)
  })

  it('tijdlijn: juiste en onjuiste plaatsing, en automatische correctie', () => {
    let g = playIntro(initialGame(10))
    const s = 3
    const tl = timelineBefore(g, s)
    const song = songsOf(g)[s]
    const good = tl.findIndex((x) => x.year > song.year)
    const goodSlot = good < 0 ? tl.length : good
    const badSlot = goodSlot === 0 ? 1 : 0
    g = run(g, { type: 'goto', phase: 'reveal', song: s, step: 'place' }, { type: 'place', song: s, team: 0, slot: goodSlot, lock: true }, { type: 'place', song: s, team: 1, slot: badSlot, lock: true })
    expect(placementOf(g, s, 0).ok).toBe(true)
    expect(placementOf(g, s, 1).ok).toBe(false)
    expect(settledSlot(tl, song, badSlot)).toBe(goodSlot)
    expect(settledSlot(tl, song, goodSlot)).toBe(goodSlot)
    // vergrendeld: niet meer te wijzigen
    g = run(g, { type: 'place', song: s, team: 0, slot: badSlot })
    expect(g.place[s][0].slot).toBe(goodSlot)
  })

  it('bij gelijke jaartallen zijn beide plekken goed', () => {
    const tl = [{ year: 1975 }, { year: 1980 }, { year: 1985 }]
    const song = { year: 1980 }
    expect(isCorrectSlot(tl, 1, song)).toBe(true) // vóór de andere 1980
    expect(isCorrectSlot(tl, 2, song)).toBe(true) // na de andere 1980
    expect(isCorrectSlot(tl, 0, song)).toBe(false)
    expect(isCorrectSlot(tl, 3, song)).toBe(false)
    expect(settledSlot(tl, song, 1)).toBe(1) // eigen gelijkwaardige keuze blijft staan
  })

  it('maximaal 3 punten per nummer: 30 bij 10 en 45 bij 15 nummers', () => {
    for (const n of [10, 15]) {
      let g = judgeAll(playIntro(initialGame(n), (s, song) => ({ artist: song.artist, title: song.title })))
      for (let s = 1; s < n; s++) {
        const tl = timelineBefore(g, s)
        const song = songsOf(g)[s]
        const i = tl.findIndex((x) => x.year > song.year)
        g = run(g, { type: 'place', song: s, team: 0, slot: i < 0 ? tl.length : i, lock: true })
      }
      g = run(g, { type: 'goto', phase: 'finale' })
      expect(scores(g)[0]).toMatchObject({ artist: n, title: n, timeline: n, total: n * 3 })
    }
  })

  it('half goed levert een half punt op (bijv. één van twee artiesten)', () => {
    let g = judgeAll(playIntro(initialGame(10), (s, song) => ({ artist: s === 0 ? 'Donnie' : song.artist, title: song.title })))
    g = run(g, { type: 'judge', song: 0, team: 0, field: 'artist', value: HALF })
    expect(verdictOf(g, 0, 0, 'artist')).toMatchObject({ ok: false, half: true, points: 0.5 })
    g = run(g, { type: 'goto', phase: 'reveal', song: 0, step: 'result' })
    expect(scores(g)[0]).toMatchObject({ artist: 0.5, title: 1, timeline: 1, total: 2.5 })
    expect(songPoints(g, 0, 0).total).toBe(2.5)
    expect([fmtPoints(2.5), fmtPoints(0.5), fmtPoints(3)]).toEqual(['2½', '½', '3'])
    expect(ranking([2.5, 2.5, 3, 0]).map((r) => r.rank)).toEqual([1, 2, 2, 4])
  })

  it('niet-beoordeelde antwoorden leveren geen punten op', () => {
    let g = playIntro(initialGame(10), (s, song) => ({ artist: song.artist, title: song.title }))
    g = run(g, { type: 'goto', phase: 'reveal', song: 0, step: 'verdict', prefill: false })
    expect(g.phase).not.toBe('reveal') // geblokkeerd
    g = { ...g, phase: 'finale' }
    expect(scores(g)[0]).toMatchObject({ artist: 0, title: 0 })
  })

  it('fase 2 start pas als alle antwoorden beoordeeld zijn', () => {
    let g = playIntro(initialGame(10), (s, song) => ({ artist: song.artist, title: song.title }))
    g = run(g, { type: 'goto', phase: 'transition', step: 'ready' })
    expect(openJudgements(g).length).toBe(10)
    g = run(g, { type: 'goto', phase: 'reveal', song: 0, step: 'select' })
    expect(g.phase).toBe('transition')
    expect(g.notice?.kind).toBe('judge')
    for (let s = 0; s < 9; s++) g = run(g, { type: 'judgeAll', song: s })
    expect(openJudgements(g)).toEqual([{ song: 9, open: 8 }])
    g = run(g, { type: 'goto', phase: 'reveal', song: 0, step: 'select' })
    expect(g.phase).toBe('transition')
    g = run(g, { type: 'judgeAll', song: 9 }, { type: 'goto', phase: 'reveal', song: 0, step: 'select' })
    expect(allJudged(g)).toBe(true)
    expect(g.phase).toBe('reveal')
  })

  it('speelt met eigen nummers uit de voorbereiding', () => {
    const songs = [
      { id: 0, artist: 'De Zilveren Snaren', title: 'Neonlicht in Vegas', year: 1964, seed: 1 },
      { id: 1, artist: 'The Velvet Comets', title: 'Gold, Gold, Gold', year: 1976, seed: 2 },
      { id: 2, artist: 'Nova Sterling', title: 'Velvet Girl', year: 1984, seed: 3 },
    ]
    let g = initialGame(10, {}, songs)
    expect(g.songCount).toBe(3)
    expect(timelineBefore(g, 2).map((s) => s.year)).toEqual([1964, 1976])
    g = run(g, { type: 'reset' })
    expect(g.songs).toBe(songs)
  })

  it('gelijkspel geeft een gedeelde eerste plaats', () => {
    expect(ranking([12, 12, 9, 12]).map((r) => [r.id, r.rank])).toEqual([
      [0, 1],
      [1, 1],
      [3, 1],
      [2, 4],
    ])
    let g = playIntro(initialGame(10), (s, song) => ({ artist: song.artist, title: song.title }))
    g = run(g, { type: 'goto', phase: 'finale', prefill: true })
    g = forceTie(g)
    const r = ranking(totals(g))
    expect(r[0].total).toBe(r[1].total)
    expect(r.filter((x) => x.rank === 1).length).toBeGreaterThanOrEqual(2)
  })
})
