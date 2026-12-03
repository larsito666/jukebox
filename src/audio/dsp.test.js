import { describe, expect, it } from 'vitest'
import {
  clampFades,
  clampFragment,
  randomStart,
  realDuration,
  reverseChannels,
  reversedOffset,
  semitonesToRatio,
  timeStretch,
} from './dsp.js'

const SR = 44100

function sine(freq, seconds) {
  const n = Math.round(SR * seconds)
  const a = new Float32Array(n)
  for (let i = 0; i < n; i++) a[i] = Math.sin((2 * Math.PI * freq * i) / SR)
  return a
}

/** Frequentie schatten via nuldoorgangen (alleen het middenstuk, randen negeren). */
function estimateFreq(a) {
  const from = Math.floor(a.length * 0.2)
  const to = Math.floor(a.length * 0.8)
  let crossings = 0
  for (let i = from + 1; i < to; i++) if (a[i - 1] < 0 && a[i] >= 0) crossings++
  return crossings / ((to - from) / SR)
}

describe('fragmentberekeningen', () => {
  it('begrenst fragmenten binnen het nummer', () => {
    expect(clampFragment(-3, 5, 100)).toEqual({ start: 0, end: 5 })
    expect(clampFragment(98, 130, 100)).toEqual({ start: 98, end: 100 })
    expect(clampFragment(10, 5, 100)).toEqual({ start: 10, end: 10 })
  })

  it('kiest een willekeurig startpunt waarbij het fragment past', () => {
    for (const r of [0, 0.5, 0.9999]) {
      const s = randomStart(200, 30, () => r)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s + 30).toBeLessThanOrEqual(200.05)
    }
    expect(randomStart(2, 30, () => 0.7)).toBe(0)
  })

  it('rekent snelheid om naar reële duur', () => {
    expect(realDuration(10, 2)).toBe(5)
    expect(realDuration(10, 0.5)).toBe(20)
  })

  it('rekent halve tonen om naar verhouding', () => {
    expect(semitonesToRatio(12)).toBeCloseTo(2)
    expect(semitonesToRatio(-12)).toBeCloseTo(0.5)
    expect(semitonesToRatio(0)).toBe(1)
  })

  it('berekent offset voor omgekeerd afspelen', () => {
    // nummer 100 s, fragment 20–30 s → omgekeerde buffer vanaf 70 s
    expect(reversedOffset(30, 100)).toBe(70)
  })

  it('keert kanalen om', () => {
    const [r] = reverseChannels([Float32Array.from([1, 2, 3])])
    expect(Array.from(r)).toEqual([3, 2, 1])
  })

  it('begrenst fades tot de fragmentlengte', () => {
    expect(clampFades(1, 1, 5)).toEqual({ fadeIn: 1, fadeOut: 1 })
    const f = clampFades(4, 4, 2)
    expect(f.fadeIn + f.fadeOut).toBeCloseTo(2)
  })
})

describe('WSOLA time-stretch', () => {
  for (const factor of [0.5, 0.8, 1.25, 2]) {
    it(`factor ${factor}: lengte klopt en toonhoogte blijft 440 Hz`, () => {
      const input = sine(440, 2)
      const [out] = timeStretch([input], factor, SR)
      expect(out.length).toBe(Math.ceil(input.length * factor))
      expect(estimateFreq(out)).toBeGreaterThan(430)
      expect(estimateFreq(out)).toBeLessThan(450)
    })
  }

  it('behoudt stereo-kanalen en amplitude', () => {
    const [l, r] = timeStretch([sine(440, 1), sine(660, 1)], 1.5, SR)
    expect(estimateFreq(r)).toBeGreaterThan(645)
    expect(estimateFreq(r)).toBeLessThan(675)
    const mid = l.subarray(l.length * 0.3, l.length * 0.7)
    const peak = mid.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(peak).toBeGreaterThan(0.8)
    expect(peak).toBeLessThan(1.2)
  })

  it('is snel genoeg voor een fragment van 30 s', () => {
    const t0 = performance.now()
    timeStretch([sine(440, 30), sine(440, 30)], 2, SR)
    const ms = performance.now() - t0
    console.log(`WSOLA 30 s stereo, factor 2: ${Math.round(ms)} ms`)
    expect(ms).toBeLessThan(5000)
  })
})
