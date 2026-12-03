import { describe, expect, it } from 'vitest'
import { autoMatch, clampFragment, cleanTitle, decodeBackup, defaultQuiz, emptySong, encodeBackup, fmt, parseFileName, parseTime, quizProblems, songStatus, toGameSongs } from './quiz.js'

// Fictieve nummers (nooit de echte quiz in de broncode)
const SONGS = [
  ['Neonlicht in Vegas', 'De Zilveren Snaren', 1979],
  ['Paper Crown', 'Ruby Calloway', 2008],
  ['Satellite Heart', 'The Velvet Comets', 1980],
  ['Gold for Nothing', 'Johnny Chrome', 1985],
  ['Gold, Gold, Gold', 'The Velvet Comets', 1976],
  ['Velvet Girl', 'Nova Sterling', 1984],
  ['Zomer op Zandvoort', 'Mira & de Maanvissers', 2023],
  ['Bon Voyage', 'Kid Kaleidoscope', 2021],
  ['Knikkers', 'MC Molenwiek', 1999],
  ['Mo Gold Mo Trouble', 'Static Orchard', 1997],
]
const testQuiz = () => ({ ...defaultQuiz(), songs: SONGS.map(([title, artist, year]) => emptySong({ title, artist, year })) })

describe('voorbereide quiz', () => {
  it('begint met een lege lijst (geen quizgegevens in de broncode)', () => {
    expect(defaultQuiz().songs).toEqual([])
  })

  it('status: bestand ontbreekt → fragmenten → klaar', () => {
    const s = emptySong({ title: 'Knikkers', artist: 'MC Molenwiek', year: 1999 })
    expect(songStatus(s)).toBe('missing')
    s.fileId = 'f1'
    s.file = { duration: 200 }
    expect(songStatus(s)).toBe('fragments')
    s.quiz = { start: 10, end: 10.5 }
    expect(songStatus(s)).toBe('fragments')
    s.reveal = { start: 60, end: 90 }
    expect(songStatus(s)).toBe('ready')
    expect(songStatus(s, new Set())).toBe('missing') // bestand niet meer in de opslag
    s.year = null
    expect(songStatus(s, new Set(['f1']))).toBe('details')
  })

  it('heel korte quizfragmenten (0,1 s) zijn toegestaan, korter niet', () => {
    const s = emptySong({ title: 'a', artist: 'b', year: 2000, fileId: 'f', file: { duration: 100 }, reveal: { start: 1, end: 2 } })
    s.quiz = { start: 5, end: 5.1 }
    expect(songStatus(s)).toBe('ready')
    s.quiz = { start: 5, end: 5.05 }
    expect(songStatus(s)).toBe('fragments')
  })

  it('koppelt bestanden automatisch op metadata en bestandsnaam', () => {
    const q = testQuiz()
    const entries = [
      { key: 'a', name: '03 Satellite Heart.m4a', meta: { title: 'Satellite Heart', artist: 'The Velvet Comets' } },
      { key: 'b', name: 'the velvet comets - gold gold gold.mp3', meta: null },
      { key: 'c', name: 'Track 7.m4a', meta: { title: 'Mo Gold Mo Trouble (feat. Polar Echo)', artist: 'Static Orchard' } },
      { key: 'd', name: 'iets anders.wav', meta: { title: 'Harbour Lights', artist: 'The Penny Lanterns' } },
      { key: 'e', name: 'MC Molenwiek - Knikkers.m4a', meta: {} },
    ]
    const m = autoMatch(q.songs, entries)
    const byTitle = Object.fromEntries(q.songs.map((s) => [s.title, m[s.id]]))
    expect(byTitle['Satellite Heart']).toBe('a')
    expect(byTitle['Gold, Gold, Gold']).toBe('b')
    expect(byTitle['Mo Gold Mo Trouble']).toBe('c')
    expect(byTitle['Knikkers']).toBe('e')
    expect(Object.values(m)).not.toContain('d')
    expect(byTitle['Gold for Nothing']).toBeUndefined() // niet verward met Gold, Gold, Gold
  })

  it('haalt toevoegingen uit titels', () => {
    expect(cleanTitle('Bon Voyage (feat. Pixie Pop)')).toBe('Bon Voyage')
    expect(cleanTitle('Gold for Nothing [Single Edit]')).toBe('Gold for Nothing')
    expect(cleanTitle('Neonlicht in Vegas - Remastered 2004')).toBe('Neonlicht in Vegas')
    expect(cleanTitle('Gold, Gold, Gold')).toBe('Gold, Gold, Gold')
  })

  it('leest artiest en titel uit bestandsnamen', () => {
    expect(parseFileName('01 - De Zilveren Snaren - Neonlicht in Vegas.m4a')).toMatchObject({ artist: 'De Zilveren Snaren', title: 'Neonlicht in Vegas' })
    expect(parseFileName('Paper Crown.mp3')).toMatchObject({ artist: '', title: 'Paper Crown' })
  })

  it('tijden: invoeren, tonen en begrenzen (0,01 s nauwkeurig)', () => {
    expect(parseTime('1:23.4')).toBeCloseTo(83.4)
    expect(parseTime('83,45')).toBeCloseTo(83.45)
    expect(parseTime('abc')).toBeNull()
    expect(fmt(83.456)).toBe('1:23.46')
    expect(fmt(5.3)).toBe('0:05.30')
    expect(clampFragment({ start: 199.98, end: 250 }, 200)).toEqual({ start: 199.9, end: 200 })
    expect(clampFragment({ start: 10, end: 9 }, 200)).toEqual({ start: 10, end: 10.1 })
  })

  it('meldt ontbrekende bestanden voordat er gespeeld wordt', () => {
    const q = testQuiz()
    expect(quizProblems(q, new Set()).length).toBe(10)
  })

  it('back-up bevat instellingen én bestanden en is weer in te lezen', async () => {
    const q = testQuiz()
    q.songs[0].fileId = 'f1'
    q.songs[0].quiz = { start: 1.2, end: 2.3 }
    const audio = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'audio/mp4' })
    const cover = new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' })
    const blob = encodeBackup(
      q,
      new Map([
        ['f1', { blob: audio, name: 'viva.m4a', kind: 'file' }],
        ['c1', { blob: cover, kind: 'cover' }],
      ]),
    )
    const back = await decodeBackup(blob)
    expect(back.quiz.songs[0]).toMatchObject({ fileId: 'f1', quiz: { start: 1.2, end: 2.3 } })
    expect([...new Uint8Array(await back.blobs.get('f1').blob.arrayBuffer())]).toEqual([1, 2, 3, 4, 5])
    expect(back.blobs.get('f1')).toMatchObject({ name: 'viva.m4a', type: 'audio/mp4', kind: 'file' })
    expect([...new Uint8Array(await back.blobs.get('c1').blob.arrayBuffer())]).toEqual([9, 8, 7])
    await expect(decodeBackup(new Blob(['nonsense']))).rejects.toThrow()
  })

  it('back-up van een volledige quiz: alle bestanden, hoezen, gegevens en fragmenten identiek terug', async () => {
    const q = testQuiz()
    const blobs = new Map()
    const bytes = (seed, n) => Uint8Array.from({ length: n }, (_, i) => (seed * 31 + i * 7) % 256)
    q.songs.forEach((s, i) => {
      s.fileId = `file-${i}`
      s.coverId = `cover-${i}`
      s.coverSource = i % 2 ? 'file' : 'manual'
      s.year = 1960 + i
      s.title = `${s.title} – ëxtra`
      s.file = { name: `${i} nummer.m4a`, size: 1000 + i, duration: 201.37 + i, meta: { title: s.title, artist: s.artist, year: 2005, album: 'Verzamel' } }
      s.quiz = { start: 12.34 + i, end: 12.85 + i }
      s.reveal = { start: 61.07, end: 89.99 }
      blobs.set(s.fileId, { blob: new Blob([bytes(i, 4000 + i)], { type: 'audio/mp4' }), name: s.file.name, type: 'audio/mp4', kind: 'file' })
      blobs.set(s.coverId, { blob: new Blob([bytes(100 + i, 900)], { type: 'image/png' }), type: 'image/png', kind: 'cover' })
    })
    q.loose = [{ fileId: 'loose-1', file: { name: 'los.mp3', size: 5 }, meta: null }]
    blobs.set('loose-1', { blob: new Blob([bytes(7, 5)], { type: 'audio/mpeg' }), name: 'los.mp3', type: 'audio/mpeg', kind: 'file' })

    const back = await decodeBackup(new Blob([await encodeBackup(q, blobs).arrayBuffer()]))
    expect(back.quiz).toEqual(JSON.parse(JSON.stringify(q)))
    expect(back.blobs.size).toBe(blobs.size)
    for (const [id, b] of blobs) {
      const got = back.blobs.get(id)
      expect(got).toMatchObject({ kind: b.kind, type: b.type })
      expect(new Uint8Array(await got.blob.arrayBuffer())).toEqual(new Uint8Array(await b.blob.arrayBuffer()))
    }
    expect(quizProblems(back.quiz, new Set([...back.blobs.keys()]))).toEqual(quizProblems(q, new Set([...blobs.keys()])))
  })

  it('zet de quiz om naar spelnummers in speelvolgorde', () => {
    const q = testQuiz()
    const g = toGameSongs(q)
    expect(g.map((s) => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(g[2]).toMatchObject({ title: 'Satellite Heart', year: 1980 })
  })
})
