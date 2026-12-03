// Audio-engine voor de proof of concept.
// Alles gebeurt lokaal in de browser: het bestand wordt gelezen met File/Blob-API's,
// nooit verstuurd.
//
// Drie afspeelmethoden om te kunnen vergelijken:
//  - 'tape'   Web Audio AudioBufferSourceNode; snelheid verandert de toonhoogte mee (als een bandrecorder).
//  - 'wsola'  Web Audio + eigen WSOLA time-stretch; snelheid en toonhoogte onafhankelijk.
//  - 'media'  HTML <audio>-element met de native preservesPitch-instelling van de browser.

import {
  clampFades,
  realDuration,
  reverseChannels,
  reversedOffset,
  semitonesToRatio,
  timeStretch,
} from './dsp.js'

export class AudioEngine {
  constructor(log = () => {}) {
    this.log = log
    this.ctx = null
    this.buffer = null
    this.reversed = null
    this.mediaEl = null
    this.mediaNode = null
    this.objectUrl = null
    this.current = null // { stop(), startedAt, realLen, songStart, songEnd, rate, reverse }
    this.output = null // optioneel AudioNode i.p.v. ctx.destination (gebruikt door de demo)
    this.onEnded = null
    this.wsolaCache = new Map()
  }

  /** AudioContext aanmaken/hervatten. Moet vanuit een gebruikersactie (klik) gebeuren, vooral op iOS. */
  async ensureContext(resume = true) {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      this.ctx = new Ctx()
      this.log(`AudioContext aangemaakt (sampleRate ${this.ctx.sampleRate} Hz)`)
      // iOS 17+: zorgt dat Web Audio ook klinkt als de stille modus aan staat.
      if (navigator.audioSession) {
        try {
          navigator.audioSession.type = 'playback'
          this.log('navigator.audioSession.type = "playback" ingesteld')
        } catch (e) {
          this.log(`audioSession instellen mislukt: ${e.message}`)
        }
      }
    }
    if (resume && this.ctx.state !== 'running') {
      await this.ctx.resume()
      this.log(`AudioContext status: ${this.ctx.state}`)
    }
    return this.ctx
  }

  /** Bestand inlezen en decoderen naar een AudioBuffer. */
  async load(file) {
    this.stop()
    // Decoderen kan ook vóór de eerste klik (hervatten gebeurt bij het afspelen)
    await this.ensureContext(false)
    this.buffer = null
    this.reversed = null
    this.wsolaCache.clear()

    const t0 = performance.now()
    const arrayBuffer = await file.arrayBuffer()
    this.buffer = await new Promise((resolve, reject) => {
      // Callback-vorm voor oudere Safari-versies; promise-vorm voor moderne browsers.
      const p = this.ctx.decodeAudioData(arrayBuffer, resolve, reject)
      if (p && typeof p.then === 'function') p.then(resolve, reject)
    })
    const ms = Math.round(performance.now() - t0)
    const mb = ((this.buffer.length * this.buffer.numberOfChannels * 4) / 1024 / 1024).toFixed(0)
    this.log(
      `Gedecodeerd in ${ms} ms: ${this.buffer.duration.toFixed(2)} s, ` +
        `${this.buffer.numberOfChannels} kanalen, ${this.buffer.sampleRate} Hz (~${mb} MB in geheugen)`,
    )

    // <audio>-element voor de native methode.
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl)
    this.objectUrl = URL.createObjectURL(file)
    if (!this.mediaEl) {
      this.mediaEl = new Audio()
      this.mediaEl.preload = 'auto'
      this.mediaEl.playsInline = true
    }
    this.mediaEl.src = this.objectUrl
    if (!this.mediaNode) {
      try {
        this.mediaNode = this.ctx.createMediaElementSource(this.mediaEl)
        this.log('<audio>-element gekoppeld aan Web Audio (voor fades)')
      } catch (e) {
        this.log(`createMediaElementSource mislukt: ${e.message}`)
      }
    }
    return this.buffer
  }

  get duration() {
    return this.buffer ? this.buffer.duration : 0
  }

  getReversed() {
    if (!this.reversed) {
      const t0 = performance.now()
      const chans = []
      for (let c = 0; c < this.buffer.numberOfChannels; c++) chans.push(this.buffer.getChannelData(c))
      this.reversed = this.makeBuffer(reverseChannels(chans))
      this.log(`Omgekeerde buffer gemaakt in ${Math.round(performance.now() - t0)} ms`)
    }
    return this.reversed
  }

  makeBuffer(channels) {
    const b = this.ctx.createBuffer(channels.length, channels[0].length, this.buffer.sampleRate)
    channels.forEach((ch, i) => b.copyToChannel(ch, i))
    return b
  }

  makeGain(realLen, fadeIn, fadeOut, when) {
    const gain = this.ctx.createGain()
    gain.connect(this.output ?? this.ctx.destination)
    this.scheduleFades(gain, realLen, fadeIn, fadeOut, when)
    return gain
  }

  scheduleFades(gain, realLen, fadeIn, fadeOut, when) {
    const f = clampFades(fadeIn, fadeOut, realLen)
    const g = gain.gain
    g.cancelScheduledValues(0)
    // Direct op de beginwaarde zetten, zodat er vóór 'when' niets op vol volume doorkomt.
    g.setValueAtTime(f.fadeIn > 0 ? 0 : 1, this.ctx.currentTime)
    if (f.fadeIn > 0) {
      g.setValueAtTime(0, when)
      g.linearRampToValueAtTime(1, when + f.fadeIn)
    } else {
      g.setValueAtTime(1, when)
    }
    if (f.fadeOut > 0) {
      g.setValueAtTime(1, when + realLen - f.fadeOut)
      g.linearRampToValueAtTime(0, when + realLen)
    }
  }

  /**
   * Fragment afspelen.
   * @param {object} o
   * @param {number} o.start       songtijd in seconden
   * @param {number} o.end         songtijd in seconden
   * @param {'tape'|'wsola'|'media'} o.method
   * @param {number} o.rate        snelheid (0.5 – 2)
   * @param {number} o.semitones   toonhoogte in halve tonen
   * @param {boolean} o.reverse
   * @param {boolean} o.preservesPitch  alleen voor 'media'
   * @param {number} o.fadeIn      seconden
   * @param {number} o.fadeOut     seconden
   */
  async play(o) {
    if (!this.buffer) throw new Error('Geen bestand geladen')
    await this.ensureContext()
    this.stop()

    const len = Math.max(0, o.end - o.start)
    if (len <= 0) throw new Error('Fragment heeft lengte 0')

    if (o.method === 'media') return this.playMedia(o, len)
    return this.playBuffer(o, len)
  }

  playBuffer(o, len) {
    const ctx = this.ctx
    const sr = this.buffer.sampleRate
    let buffer
    let offset
    let bufLen
    let playbackRate
    let detune = 0
    const realLen = realDuration(len, o.rate)

    if (o.method === 'wsola') {
      // Fragment uitsnijden, eventueel omkeren, en time-stretchen.
      const pitch = semitonesToRatio(o.semitones)
      const factor = pitch / o.rate // lengte na stretch / originele lengte
      const key = `${o.start}|${o.end}|${o.reverse}|${factor.toFixed(5)}`
      buffer = this.wsolaCache.get(key)
      if (!buffer) {
        const t0 = performance.now()
        const s0 = Math.floor(o.start * sr)
        const s1 = Math.floor(o.end * sr)
        let chans = []
        for (let c = 0; c < this.buffer.numberOfChannels; c++) {
          chans.push(this.buffer.getChannelData(c).subarray(s0, s1))
        }
        if (o.reverse) chans = reverseChannels(chans)
        const stretched = timeStretch(chans, factor, sr)
        buffer = this.makeBuffer(stretched)
        this.log(
          `WSOLA: ${len.toFixed(1)} s fragment, factor ${factor.toFixed(3)} verwerkt in ` +
            `${Math.round(performance.now() - t0)} ms`,
        )
        if (this.wsolaCache.size > 20) this.wsolaCache.clear()
        this.wsolaCache.set(key, buffer)
      }
      offset = 0
      bufLen = buffer.duration
      playbackRate = pitch
    } else {
      // 'tape': snelheid en toonhoogte gekoppeld. Detune (cent) verandert ook de snelheid.
      buffer = o.reverse ? this.getReversed() : this.buffer
      offset = o.reverse ? reversedOffset(o.end, this.buffer.duration) : o.start
      bufLen = len
      playbackRate = o.rate
      detune = o.semitones * 100
    }

    const effectiveRate = playbackRate * (detune ? semitonesToRatio(o.semitones) : 1)
    const actualReal = bufLen / effectiveRate
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = playbackRate
    if (detune && src.detune) src.detune.value = detune

    const when = ctx.currentTime + 0.03
    const gain = this.makeGain(actualReal, o.fadeIn, o.fadeOut, when)
    src.connect(gain)
    // start(when, offset, duration): duration is in buffertijd, stopt dus automatisch.
    src.start(when, offset, bufLen)

    const startedPerf = performance.now() + 30
    const handle = {
      method: o.method,
      startedAt: when,
      realLen: actualReal,
      songStart: o.start,
      songEnd: o.end,
      reverse: o.reverse,
      stopped: false,
      stop: () => {
        handle.stopped = true
        try {
          src.stop()
        } catch {
          /* al gestopt */
        }
      },
    }
    src.onended = () => {
      gain.disconnect()
      const measured = (performance.now() - startedPerf) / 1000
      if (this.current === handle) this.current = null
      this.onEnded?.({ measured, expected: actualReal, method: o.method, manual: handle.stopped })
    }
    this.current = handle
    if (o.method === 'tape' && o.semitones) {
      this.log(
        `Let op: in 'tape'-modus verandert toonhoogte ook de snelheid (effectief ${effectiveRate.toFixed(3)}x)`,
      )
    }
    return handle
  }

  async playMedia(o, len) {
    if (o.reverse) throw new Error('Achterstevoren afspelen kan niet met het <audio>-element')
    const el = this.mediaEl
    const ctx = this.ctx
    const realLen = realDuration(len, o.rate)

    el.pause()
    el.currentTime = o.start
    el.playbackRate = o.rate
    // preservesPitch (standaard), met prefixen voor oudere Safari/Firefox.
    el.preservesPitch = o.preservesPitch
    el.webkitPreservesPitch = o.preservesPitch
    el.mozPreservesPitch = o.preservesPitch

    let gain = null
    if (this.mediaNode) {
      this.mediaNode.disconnect()
      // Stil beginnen; de fades worden pas ingepland zodra het element echt speelt.
      gain = ctx.createGain()
      gain.gain.value = o.fadeIn > 0 ? 0 : 1
      gain.connect(this.output ?? ctx.destination)
      this.mediaNode.connect(gain)
    }

    // Wachten tot de seek klaar is, zodat de meting eerlijk is.
    await new Promise((resolve) => {
      if (!el.seeking) return resolve()
      el.addEventListener('seeked', resolve, { once: true })
    })

    const startedPerf = performance.now()
    let stopped = false
    let raf = 0
    let timer = 0
    const finish = () => {
      if (stopped) return
      stopped = true
      el.pause()
      cancelAnimationFrame(raf)
      clearTimeout(timer)
      const measured = (performance.now() - startedPerf) / 1000
      const overshoot = el.currentTime - o.end
      if (this.current === handle) this.current = null
      this.onEnded?.({ measured, expected: realLen, method: 'media', overshoot })
    }
    // Stoppen op basis van currentTime (rAF) met een timer als vangnet.
    const tick = () => {
      if (stopped) return
      if (el.currentTime >= o.end || el.ended) return finish()
      raf = requestAnimationFrame(tick)
    }
    timer = setTimeout(finish, realLen * 1000 + 250)

    const handle = {
      method: 'media',
      startedAt: ctx.currentTime,
      realLen,
      songStart: o.start,
      songEnd: o.end,
      reverse: false,
      stop: () => {
        stopped = true
        el.pause()
        cancelAnimationFrame(raf)
        clearTimeout(timer)
      },
    }
    this.current = handle
    await el.play()
    handle.startedAt = ctx.currentTime
    if (gain) this.scheduleFades(gain, realLen, o.fadeIn, o.fadeOut, ctx.currentTime)
    raf = requestAnimationFrame(tick)
    return handle
  }

  /** Huidige positie in songtijd (bij benadering) voor de voortgangsweergave. */
  position() {
    const c = this.current
    if (!c) return null
    if (c.method === 'media') return this.mediaEl.currentTime
    const elapsed = Math.max(0, this.ctx.currentTime - c.startedAt)
    const frac = Math.min(1, elapsed / c.realLen)
    const span = c.songEnd - c.songStart
    return c.reverse ? c.songEnd - frac * span : c.songStart + frac * span
  }

  stop() {
    if (this.current) {
      this.current.stop()
      this.current = null
    }
  }
}
