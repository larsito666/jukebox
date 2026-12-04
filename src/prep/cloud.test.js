import { describe, expect, it } from 'vitest'
import { quizHash, syncPlan } from './cloud.js'

const quiz = (title = 'Nummer A', extra = {}) => ({ format: 'jukebox-quiz', version: 1, name: 'Muziekquiz', songs: [{ id: 's1', title, artist: 'X', year: 1980, fileId: 'f1' }], loose: [], ...extra })

describe('quizHash', () => {
  it('hangt alleen af van de inhoud, niet van veldvolgorde, losse bestanden of opslagtijd', () => {
    const a = quiz()
    const b = { songs: [{ fileId: 'f1', year: 1980, artist: 'X', title: 'Nummer A', id: 's1' }], name: 'Muziekquiz', version: 1, format: 'jukebox-quiz', loose: [{ fileId: 'los' }], updated: 123 }
    expect(quizHash(a)).toBe(quizHash(b))
    expect(quizHash(quiz('Nummer B'))).not.toBe(quizHash(a))
  })
})

describe('syncPlan', () => {
  const L = quiz()
  const h = quizHash(L)
  const other = quizHash(quiz('Elders gewijzigd'))

  it('nieuw toestel of lege quiz: de cloudversie binnenhalen', () => {
    expect(syncPlan({ local: null, complete: false, base: null, cloud: h })).toBe('download')
    expect(syncPlan({ local: { songs: [] }, complete: false, base: h, cloud: h })).toBe('download')
  })

  it('een lege of onvolledige quiz komt nooit in de cloud', () => {
    expect(syncPlan({ local: null, complete: false, base: null, cloud: null })).toBe('none')
    expect(syncPlan({ local: L, complete: false, base: null, cloud: null })).toBe('none')
    expect(syncPlan({ local: quiz('Half af'), complete: false, base: h, cloud: h })).toBe('protect')
  })

  it('volledige quiz en nog niets in de cloud: opslaan', () => {
    expect(syncPlan({ local: L, complete: true, base: null, cloud: null })).toBe('upload')
  })

  it('gelijk: niets doen, tenzij er lokaal bestanden ontbreken', () => {
    expect(syncPlan({ local: L, complete: true, base: null, cloud: h })).toBe('ok')
    expect(syncPlan({ local: L, complete: false, base: h, cloud: h })).toBe('download')
  })

  it('alleen hier gewijzigd: opslaan; alleen elders gewijzigd: binnenhalen', () => {
    expect(syncPlan({ local: quiz('Hier gewijzigd'), complete: true, base: h, cloud: h })).toBe('upload')
    expect(syncPlan({ local: L, complete: true, base: h, cloud: other })).toBe('download')
  })

  it('beide gewijzigd of nooit gelijk geweest: de organisator kiest (volledig) of de cloud wint (onvolledig)', () => {
    expect(syncPlan({ local: quiz('Hier'), complete: true, base: h, cloud: other })).toBe('conflict')
    expect(syncPlan({ local: quiz('Hier'), complete: true, base: null, cloud: other })).toBe('conflict')
    expect(syncPlan({ local: quiz('Hier'), complete: false, base: null, cloud: other })).toBe('download')
  })
})
