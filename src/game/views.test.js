import { describe, expect, it } from 'vitest'
import { STEPS, initialGame, reducer, scores } from './rules.js'
import { actionLater, teamAction, teamView } from './views.js'

const run = (g, ...actions) => actions.reduce(reducer, g)
const songs = [
  { id: 0, artist: 'De Zilveren Snaren', title: 'Neonlicht in Vegas', year: 1964, seed: 1, color: '#a00', fileId: 'f0', quiz: { start: 1, end: 3 }, reveal: { start: 40, end: 70 } },
  { id: 1, artist: 'The Velvet Comets', title: 'Gold, Gold, Gold', year: 1976, seed: 2, color: '#0a0', fileId: 'f1', quiz: { start: 2, end: 4 }, reveal: { start: 50, end: 80 } },
  { id: 2, artist: 'Nova Sterling', title: 'Velvet Girl', year: 1984, seed: 3, color: '#00a', fileId: 'f2', quiz: { start: 5, end: 6 }, reveal: { start: 60, end: 90 } },
]
const live = (n = 2) => initialGame(10, { live: true, view: 'organizer' }, songs, Array.from({ length: n }, (_, i) => ({ name: `Team ${i + 1}` })))
const hidden = (v) => JSON.stringify(v)

describe('teamweergave (telefoon)', () => {
  it('fase 1: geen titels, artiesten, jaartallen of muziekgegevens', () => {
    let g = run(live(), { type: 'goto', phase: 'intro', song: 1, step: 'answer' })
    const v = teamView(g, 0)
    const json = hidden(v)
    for (const s of songs) {
      expect(json).not.toContain(s.title)
      expect(json).not.toContain(String(s.year))
    }
    expect(json).not.toMatch(/fileId|"quiz"|"reveal":\{|f0|f1/)
    expect(v.songs.every((s) => s.year === null && s.artist === '')).toBe(true)
  })

  it('toont eigen antwoorden, van andere teams alleen of ze ingeleverd hebben', () => {
    let g = run(live(), { type: 'goto', phase: 'intro', song: 0, step: 'answer' })
    g = run(g, { type: 'draft', song: 0, team: 1, field: 'artist', value: 'Elvis' }, { type: 'submit', song: 0, team: 1 }, { type: 'draft', song: 0, team: 0, field: 'title', value: 'Vegas' })
    const v = teamView(g, 0)
    expect(v.answers[0][0]).toMatchObject({ title: 'Vegas', submitted: false })
    expect(v.answers[0][1]).toEqual({ artist: '', title: '', submitted: true })
  })

  it('live: inleveren zonder waarden gebruikt de eigen invoer (geen voorbeeldantwoorden)', () => {
    let g = run(live(), { type: 'goto', phase: 'intro', song: 0, step: 'answer' }, { type: 'submit', song: 0, team: 1 })
    expect(g.answers[0][1]).toMatchObject({ artist: '', title: '', submitted: true })
  })

  it('fase 2: artiest en titel vanaf de onthulling, jaartal pas bij de jaartalonthulling', () => {
    let g = live()
    for (let s = 0; s < 3; s++) g = run(g, { type: 'judgeAll', song: s })
    g = run(g, { type: 'goto', phase: 'reveal', song: 2, step: 'select' })
    expect(teamView(g, 0).songs[2]).toMatchObject({ title: '', year: null })
    expect(teamView(g, 0).songs[1]).toMatchObject({ title: 'Gold, Gold, Gold', year: 1976 }) // eerder nummer: bekend
    g = run(g, { type: 'step', step: 'reveal' })
    expect(teamView(g, 0).songs[2]).toMatchObject({ title: 'Velvet Girl', year: null })
    g = run(g, { type: 'step', step: 'place' })
    expect(teamView(g, 0).songs[2].year).toBe(null)
    g = run(g, { type: 'step', step: 'result' })
    expect(teamView(g, 0).songs[2].year).toBe(1984)
  })

  it('tijdlijnkeuzes van andere teams pas na de jaartalonthulling; de stand klopt op de telefoon', () => {
    let g = live()
    for (let s = 0; s < 3; s++) g = run(g, { type: 'judgeAll', song: s })
    g = run(g, { type: 'goto', phase: 'reveal', song: 1, step: 'place' }, { type: 'place', song: 1, team: 0, slot: 1, lock: true }, { type: 'place', song: 1, team: 1, slot: 0, lock: true })
    expect(teamView(g, 0).place[1]).toEqual([{ slot: 1, locked: true }, null])
    g = run(g, { type: 'step', step: 'result' })
    const v = teamView(g, 0)
    expect(v.place[1][1]).toEqual({ slot: 0, locked: true })
    expect(scores(v)).toEqual(scores(g))
  })

  it('overgang: geen oordelen, titels of jaartallen op de telefoon, ook niet als alles beoordeeld is', () => {
    let g = run(live(), { type: 'goto', phase: 'transition', step: 'ready' })
    for (let s = 0; s < 3; s++) g = run(g, { type: 'judgeAll', song: s })
    const v = teamView(g, 0)
    expect(v.judge.flat().every((j) => j.artist === null && j.title === null)).toBe(true)
    expect(scores(v).map((r) => r.total)).toEqual(scores(g).map((r) => r.total))
    expect(v.songs.every((x) => x.title === '' && x.year === null)).toBe(true)
  })

  it('hoes pas na de onthulling', () => {
    let g = run(live(), { type: 'judgeAll', song: 0 }, { type: 'judgeAll', song: 1 }, { type: 'judgeAll', song: 2 }, { type: 'goto', phase: 'reveal', song: 0, step: 'select' })
    const covers = ['data:image/jpeg;base64,AAA']
    expect(teamView(g, 0, { covers }).songs[0].coverUrl).toBeUndefined()
    g = run(g, { type: 'step', step: 'reveal' })
    expect(teamView(g, 0, { covers }).songs[0].coverUrl).toBe(covers[0])
  })
})

describe('acties van een team', () => {
  it('eigen teamnaam: alleen in de wachtkamer, opgeschoond, niet leeg en niet dubbel', () => {
    let g = live(3)
    const a = teamAction(g, 1, { type: 'name', team: 2, name: '  De   Draaitafels  ' })
    expect(a).toEqual({ type: 'name', team: 1, name: 'De Draaitafels' }) // altijd het eigen team
    g = run(g, a)
    expect(g.teams.map((t) => t.name)).toEqual(['Team 1', 'De Draaitafels', 'Team 3'])
    expect(teamAction(g, 0, { type: 'name', name: 'de draaitafels' })).toBeNull() // al gekozen
    expect(teamAction(g, 0, { type: 'name', name: '   ' })).toBeNull()
    expect(teamAction(g, 0, { type: 'name', name: 'x'.repeat(60) }).name).toHaveLength(24)
    expect(teamAction(g, 1, { type: 'name', name: 'De Draaitafels' })).not.toBeNull() // eigen naam opnieuw mag
    g = run(g, { type: 'goto', phase: 'opening' })
    expect(teamAction(g, 0, { type: 'name', name: 'Te laat' })).toBeNull()
    expect(run(g, { type: 'name', team: 0, name: 'Te laat' }).teams[0].name).toBe('Team 1')
    expect(actionLater(g, { type: 'name', name: 'x' })).toBe(false)
  })

  it('alleen voor het eigen team, het huidige nummer en het juiste moment', () => {
    let g = run(live(), { type: 'goto', phase: 'intro', song: 1, step: 'answer' })
    expect(teamAction(g, 0, { type: 'draft', song: 1, team: 1, field: 'artist', value: 'x' })).toMatchObject({ team: 0 })
    expect(teamAction(g, 0, { type: 'draft', song: 0, field: 'artist', value: 'x' })).toBeNull() // ander nummer
    expect(teamAction(g, 0, { type: 'judge', song: 1, field: 'artist', value: true })).toBeNull() // geen beoordeling
    expect(teamAction(g, 0, { type: 'goto', phase: 'finale' })).toBeNull()
    expect(teamAction(g, 0, { type: 'place', song: 1, slot: 0 })).toBeNull() // niet in fase 1
    expect(teamAction(g, 5, { type: 'submit', song: 1 })).toBeNull() // bestaat niet
    g = run(g, { type: 'step', step: 'done' })
    expect(teamAction(g, 0, { type: 'submit', song: 1 })).toBeNull() // gesloten
  })

  it('tijdlijn: alleen geldige plekken', () => {
    let g = live()
    for (let s = 0; s < 3; s++) g = run(g, { type: 'judgeAll', song: s })
    g = run(g, { type: 'goto', phase: 'reveal', song: 2, step: 'place' })
    expect(teamAction(g, 1, { type: 'place', song: 2, slot: 2, lock: true })).toEqual({ type: 'place', song: 2, team: 1, slot: 2, lock: true })
    expect(teamAction(g, 1, { type: 'place', song: 2, slot: 3 })).toBeNull()
    expect(teamAction(g, 1, { type: 'place', song: 2, slot: -1 })).toBeNull()
  })

  it('geen dubbele bevestiging: na inleveren of vergrendelen wordt niets meer aangenomen', () => {
    let g = run(live(), { type: 'goto', phase: 'intro', song: 1, step: 'answer' })
    g = run(g, teamAction(g, 0, { type: 'submit', song: 1, values: { artist: 'A', title: 'B' } }))
    expect(teamAction(g, 0, { type: 'submit', song: 1, values: { artist: 'X', title: 'Y' } })).toBeNull()
    expect(teamAction(g, 0, { type: 'draft', song: 1, field: 'artist', value: 'X' })).toBeNull()
    expect(g.answers[1][0]).toMatchObject({ artist: 'A', title: 'B', submitted: true })
    for (let s = 0; s < 3; s++) g = run(g, { type: 'judgeAll', song: s })
    g = run(g, { type: 'goto', phase: 'reveal', song: 2, step: 'place' })
    g = run(g, teamAction(g, 0, { type: 'place', song: 2, slot: 1, lock: true }))
    expect(teamAction(g, 0, { type: 'place', song: 2, slot: 0, lock: true })).toBeNull()
    expect(g.place[2][0]).toEqual({ slot: 1, locked: true })
  })

  it('één team: niet wachten op anderen', () => {
    let g = run(live(1), { type: 'goto', phase: 'intro', song: 0, step: 'answer' }, { type: 'submit', song: 0, team: 0 })
    expect(g.confirmed.length).toBe(g.teams.length)
    expect(g.answers[0].length).toBe(1)
  })
})

describe('acties die vooruitlopen op de organisatie (hervatten)', () => {
  it('antwoord en plaatsing wachten tot het juiste moment; te late acties niet', () => {
    let g = { ...initialGame(10), live: true, phase: 'intro', song: 5, step: 'select' }
    const submit = { type: 'submit', song: 5, values: { artist: 'x', title: '' } }
    expect(teamAction(g, 0, submit)).toBeNull()
    expect(actionLater(g, submit)).toBe(true)
    expect(actionLater(g, { ...submit, song: 4 })).toBe(false) // te laat
    g = { ...g, step: 'answer' }
    expect(teamAction(g, 0, submit)).toMatchObject({ type: 'submit', team: 0 })
    expect(actionLater({ ...g, step: 'done' }, submit)).toBe(false)
    const place = { type: 'place', song: 3, slot: 1, lock: true }
    expect(actionLater({ ...g, phase: 'reveal', song: 3, step: 'verdict' }, place)).toBe(true)
    expect(actionLater({ ...g, phase: 'reveal', song: 3, step: 'result' }, place)).toBe(false)
    expect(actionLater(g, { type: 'judge', song: 6 })).toBe(false)
  })
})

describe('geheimhouding over een volledig spel (2 teams)', () => {
  it('team B ziet bij geen enkele stap toekomstige titels, artiesten, jaartallen, antwoorden van A of fragmenten', () => {
    let g = { ...initialGame(10, {}, null, ['Team A', 'Team B']), live: true }
    const songs = g.songs
    const leaks = []
    const check = () => {
      const v = teamView(g, 1)
      // eigen antwoorden van B mogen natuurlijk de echte titel bevatten
      const json = JSON.stringify({ ...v, answers: v.answers.map((r) => r.map((x, t) => (t === 1 ? null : x))) })
      const k = STEPS.reveal.indexOf(g.step)
      songs.forEach((s, i) => {
        const past = g.phase === 'finale' || (g.phase === 'reveal' && i < g.song)
        const now = g.phase === 'reveal' && i === g.song
        if (!past && !(now && k >= 1) && (json.includes(s.title) || json.includes(s.artist))) leaks.push(`${g.phase}.${g.step}.${g.song}: nummer ${i}`)
        if (!past && !(now && k >= 4) && v.songs[i].year != null) leaks.push(`${g.phase}.${g.step}.${g.song}: jaartal ${i}`)
      })
      if (g.phase !== 'finale' && v.answers.some((r) => r[0].artist || r[0].title)) leaks.push(`${g.phase}.${g.step}: antwoord A`)
      if (/fileId|"sample":(?!null)/.test(json)) leaks.push(`${g.phase}.${g.step}: fragmentgegevens`)
    }
    const go = (a) => {
      expect(a).toBeTruthy()
      g = reducer(g, a)
      check()
    }
    check()
    go({ type: 'goto', phase: 'opening', step: 'dark' })
    for (let s = 0; s < 10; s++) {
      go({ type: 'goto', phase: 'intro', song: s, step: 'select' })
      go({ type: 'step', step: 'answer', keepConfirmed: true })
      for (const [t, ok] of [[0, true], [1, s % 2 === 0]])
        go(teamAction(g, t, { type: 'submit', song: s, values: { artist: ok ? songs[s].artist : 'Gok', title: ok ? songs[s].title : '' } }))
      go({ type: 'step', step: 'done', keepConfirmed: true })
    }
    go({ type: 'goto', phase: 'transition', step: 'build' })
    go({ type: 'step', step: 'ready' })
    for (let s = 0; s < 10; s++) go({ type: 'judgeAll', song: s })
    for (let s = 0; s < 10; s++) {
      go({ type: 'goto', phase: 'reveal', song: s, step: 'select' })
      for (const st of ['reveal', 'verdict', ...(s ? ['place'] : []), 'result', 'standings']) {
        go({ type: 'step', step: st })
        if (st === 'place') {
          go(teamAction(g, 0, { type: 'place', song: s, slot: s, lock: true }))
          go(teamAction(g, 1, { type: 'place', song: s, slot: 0, lock: true }))
        }
      }
    }
    go({ type: 'goto', phase: 'finale' })
    expect(leaks).toEqual([])
    expect(g.phase).toBe('finale')
  })
})
