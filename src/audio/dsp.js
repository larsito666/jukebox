// Pure DSP- en rekenfuncties, zonder afhankelijkheid van de browser.
// Hierdoor zijn ze met Vitest in Node te testen.

/** Begrens een fragment tot de lengte van het nummer. */
export function clampFragment(start, end, duration) {
  const s = Math.min(Math.max(0, Number(start) || 0), duration)
  const e = Math.min(Math.max(s, Number(end) || 0), duration)
  return { start: s, end: e }
}

/** Willekeurig startpunt zodat een fragment van `length` seconden binnen het nummer valt. */
export function randomStart(duration, length, rnd = Math.random) {
  const max = Math.max(0, duration - length)
  return Math.round(rnd() * max * 10) / 10
}

/** Toonhoogteverschuiving in halve tonen omzetten naar een frequentieverhouding. */
export function semitonesToRatio(semitones) {
  return Math.pow(2, semitones / 12)
}

/** Reële afspeelduur van een fragment bij een bepaalde snelheid. */
export function realDuration(fragmentLength, rate) {
  return fragmentLength / rate
}

/** Bij omgekeerd afspelen: positie van songtijd `t` in de omgekeerde buffer. */
export function reversedOffset(end, duration) {
  return Math.max(0, duration - end)
}

/** Kopie van kanaaldata, achterstevoren. */
export function reverseChannels(channels) {
  return channels.map((ch) => {
    const out = new Float32Array(ch.length)
    for (let i = 0, n = ch.length; i < n; i++) out[i] = ch[n - 1 - i]
    return out
  })
}

/**
 * Fade-tijden begrenzen zodat fade-in en fade-out samen nooit langer zijn dan het fragment.
 * Alle waarden in reële seconden.
 */
export function clampFades(fadeIn, fadeOut, realLen) {
  let fi = Math.max(0, fadeIn)
  let fo = Math.max(0, fadeOut)
  const total = fi + fo
  if (total > realLen && total > 0) {
    const k = realLen / total
    fi *= k
    fo *= k
  }
  return { fadeIn: fi, fadeOut: fo }
}

function hann(n) {
  const w = new Float32Array(n)
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
  return w
}

/**
 * Time-stretch met behoud van toonhoogte (WSOLA: Waveform Similarity Overlap-Add).
 *
 * @param {Float32Array[]} channels  kanaaldata
 * @param {number} factor            uitvoerlengte / invoerlengte (2 = twee keer zo lang = half zo snel)
 * @param {number} sampleRate
 * @returns {Float32Array[]}
 */
export function timeStretch(channels, factor, sampleRate) {
  const inLen = channels[0].length
  if (Math.abs(factor - 1) < 1e-4) return channels.map((c) => c.slice())

  const N = 2 * Math.round((0.04 * sampleRate) / 2) // ~40 ms frame, even
  const hopOut = N / 2
  const delta = Math.round(0.012 * sampleRate) // zoekbereik ±12 ms
  const outLen = Math.ceil(inLen * factor)

  if (inLen < N + 2 * delta) {
    // Te kort voor WSOLA: eenvoudige lineaire resampling als noodoplossing.
    return channels.map((ch) => {
      const out = new Float32Array(outLen)
      for (let i = 0; i < outLen; i++) out[i] = ch[Math.min(inLen - 1, Math.floor(i / factor))]
      return out
    })
  }

  // Mono-mix voor de gelijkenisbepaling.
  const mono = new Float32Array(inLen)
  for (const ch of channels) for (let i = 0; i < inLen; i++) mono[i] += ch[i] / channels.length

  const win = hann(N)
  const out = channels.map(() => new Float32Array(outLen + N))
  const norm = new Float32Array(outLen + N)
  const maxPos = inLen - N
  const L = hopOut // lengte van het overlapgebied

  let prevPos = 0
  for (let k = 0, outPos = 0; outPos < outLen; k++, outPos += hopOut) {
    const nominal = Math.round(outPos / factor)
    let pos
    if (k === 0) {
      pos = 0
    } else {
      // Natuurlijke voortzetting van het vorige frame.
      const target = Math.min(prevPos + hopOut, maxPos)
      const lo = Math.max(0, Math.min(maxPos, nominal - delta))
      const hi = Math.max(0, Math.min(maxPos, nominal + delta))
      // Grove zoekstap, daarna verfijnen rond het beste punt.
      const coarse = (stepLag, stepSmp, from, to) => {
        let best = from
        let bestScore = -Infinity
        for (let p = from; p <= to; p += stepLag) {
          let s = 0
          for (let i = 0; i < L; i += stepSmp) s += mono[p + i] * mono[target + i]
          if (s > bestScore) {
            bestScore = s
            best = p
          }
        }
        return best
      }
      const c = coarse(4, 4, lo, hi)
      pos = coarse(1, 2, Math.max(lo, c - 4), Math.min(hi, c + 4))
    }
    pos = Math.min(Math.max(0, pos), maxPos)

    for (let ci = 0; ci < channels.length; ci++) {
      const src = channels[ci]
      const dst = out[ci]
      for (let i = 0; i < N; i++) dst[outPos + i] += src[pos + i] * win[i]
    }
    for (let i = 0; i < N; i++) norm[outPos + i] += win[i]
    prevPos = pos
  }

  return out.map((dst) => {
    const res = new Float32Array(outLen)
    for (let i = 0; i < outLen; i++) res[i] = norm[i] > 1e-3 ? dst[i] / norm[i] : 0
    return res
  })
}

/** Standaard quizstappen: eerst 1 seconde, daarna 3, 5 en 10. */
export const QUIZ_STEPS = [1, 3, 5, 10]

/** Formatteer seconden als m:ss.s */
export function formatTime(sec) {
  if (!Number.isFinite(sec)) return '–'
  const m = Math.floor(sec / 60)
  const s = sec - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}
