// Geluid voor de demo: originele, volledig gesynthetiseerde mechanische effecten en
// testmelodieën (Web Audio). Optioneel speelt een lokaal gekozen muziekbestand via de
// bestaande AudioEngine. Er worden geen muziekbestanden meegeleverd of verstuurd.
import { AudioEngine } from '../audio/engine.js'
import { readMetadata } from '../audio/metadata.js'
import { rng } from './data.js'
import { FADES } from '../prep/quiz.js'

class DemoAudio {
  constructor() {
    this.engine = new AudioEngine(() => {})
    this.ctx = null
    this.enabled = true
    this.userFile = null // { name, duration, meta }
    this.musicStop = null
    this.levelData = null
  }

  /** Moet vanuit een tik/klik worden aangeroepen (iOS). */
  async unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') await this.ctx.resume()
      return
    }
    await this.engine.ensureContext()
    const ctx = (this.ctx = this.engine.ctx)
    this.master = ctx.createGain()
    this.master.gain.value = this.enabled ? 1 : 0
    this.master.connect(ctx.destination)
    // Lichte compressie zodat effecten en muziek samen niet vervormen
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 4
    comp.connect(this.master)
    this.musicBus = ctx.createGain()
    this.musicBus.gain.value = 0.9
    this.sfxBus = ctx.createGain()
    this.sfxBus.gain.value = 0.7
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 512
    this.levelData = new Uint8Array(this.analyser.fftSize)
    this.musicBus.connect(this.analyser)
    this.musicBus.connect(comp)
    this.sfxBus.connect(comp)
    this.engine.output = this.musicBus
    this.noiseBuf = this.makeNoise(2)
    this.crackleBuf = this.makeCrackle(4)
  }

  get ready() {
    return !!this.ctx
  }

  setEnabled(on) {
    this.enabled = on
    if (this.master) this.master.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.05)
  }

  /** Audioniveau 0..1 voor lichteffecten. */
  level = () => {
    if (!this.analyser) return 0
    this.analyser.getByteTimeDomainData(this.levelData)
    let sum = 0
    for (let i = 0; i < this.levelData.length; i++) {
      const v = (this.levelData[i] - 128) / 128
      sum += v * v
    }
    return Math.min(1, Math.sqrt(sum / this.levelData.length) * 4)
  }

  async loadUserFile(file) {
    await this.unlock()
    const [meta] = await Promise.all([readMetadata(file).catch(() => null), this.engine.load(file)])
    this.userFile = { name: file.name, duration: this.engine.duration, meta }
    this.clipKey = null // de engine bevat nu dit bestand
    return this.userFile
  }

  // ───────── Bouwstenen ─────────
  makeNoise(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    return b
  }
  makeCrackle(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * 0.015
      if (Math.random() < 0.0007) {
        const amp = 0.2 + Math.random() * 0.5
        for (let k = 0; k < 30 && i + k < d.length; k++) d[i + k] += amp * (Math.random() * 2 - 1) * Math.exp(-k / 6)
      }
    }
    return b
  }
  t(offset = 0) {
    return this.ctx.currentTime + offset
  }
  env(gainNode, t, a, peak, dec, sustain = 0.0001) {
    const g = gainNode.gain
    g.setValueAtTime(0.0001, t)
    g.linearRampToValueAtTime(peak, t + a)
    g.exponentialRampToValueAtTime(Math.max(sustain, 0.0001), t + a + dec)
  }
  osc(type, freq, t, dur, peak = 0.3, { attack = 0.005, dest = this.sfxBus, detune = 0 } = {}) {
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    o.detune.value = detune
    this.env(g, t, attack, peak, dur)
    o.connect(g).connect(dest)
    o.start(t)
    o.stop(t + attack + dur + 0.05)
    return o
  }
  noise(t, dur, { type = 'bandpass', freq = 2000, q = 1, peak = 0.3, attack = 0.002, dest = this.sfxBus } = {}) {
    const s = this.ctx.createBufferSource()
    s.buffer = this.noiseBuf
    s.loop = true
    const f = this.ctx.createBiquadFilter()
    f.type = type
    f.frequency.setValueAtTime(freq, t)
    f.Q.value = q
    const g = this.ctx.createGain()
    this.env(g, t, attack, peak, dur)
    s.connect(f).connect(g).connect(dest)
    s.start(t, Math.random())
    s.stop(t + attack + dur + 0.05)
    return { src: s, filter: f }
  }

  // ───────── Effecten ─────────
  play(name, ...args) {
    if (!this.ctx || !this.enabled) return
    try {
      this[`sfx_${name}`]?.(...args)
    } catch {
      /* effect mag nooit het spel breken */
    }
  }

  sfx_click(at = 0, pitch = 1) {
    const t = this.t(at)
    this.noise(t, 0.03, { freq: 3500 * pitch, q: 2, peak: 0.5 })
    this.osc('sine', 180 * pitch, t, 0.05, 0.25)
  }
  sfx_key(at = 0) {
    const t = this.t(at)
    this.noise(t, 0.025, { freq: 2500, q: 3, peak: 0.6 })
    this.osc('square', 95, t, 0.04, 0.12)
    this.noise(t + 0.09, 0.02, { freq: 4200, q: 4, peak: 0.25 })
  }
  sfx_motor(dur = 1, at = 0) {
    const t = this.t(at)
    const o = this.ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(38, t)
    o.frequency.linearRampToValueAtTime(52, t + dur * 0.3)
    o.frequency.linearRampToValueAtTime(44, t + dur)
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 420
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.16, t + 0.08)
    g.gain.setValueAtTime(0.16, t + dur - 0.1)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    o.connect(f).connect(g).connect(this.sfxBus)
    o.start(t)
    o.stop(t + dur + 0.05)
    this.noise(t, dur, { type: 'bandpass', freq: 900, q: 0.8, peak: 0.05, attack: 0.1 })
    this.sfx_click(at)
    this.sfx_click(at + dur, 0.8)
  }
  sfx_whoosh(at = 0, dur = 0.6) {
    const t = this.t(at)
    const { filter } = this.noise(t, dur, { freq: 400, q: 1.5, peak: 0.25, attack: dur * 0.5 })
    filter.frequency.exponentialRampToValueAtTime(3500, t + dur)
  }
  sfx_needle(at = 0) {
    const t = this.t(at)
    this.osc('sine', 70, t, 0.25, 0.5)
    this.noise(t, 0.05, { freq: 1200, q: 0.7, peak: 0.4 })
    this.startCrackle(at)
  }
  startCrackle(at = 0) {
    this.stopCrackle()
    const s = this.ctx.createBufferSource()
    s.buffer = this.crackleBuf
    s.loop = true
    const f = this.ctx.createBiquadFilter()
    f.type = 'highpass'
    f.frequency.value = 900
    const g = this.ctx.createGain()
    g.gain.value = 0.35
    s.connect(f).connect(g).connect(this.sfxBus)
    s.start(this.t(at))
    this.crackle = { s, g }
  }
  stopCrackle() {
    if (!this.crackle) return
    const { s, g } = this.crackle
    g.gain.setTargetAtTime(0, this.t(), 0.1)
    s.stop(this.t(0.5))
    this.crackle = null
  }
  sfx_power(at = 0) {
    const t = this.t(at)
    this.sfx_click(at, 0.6)
    // Opkomende transformatorbrom
    const o = this.ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(30, t)
    o.frequency.exponentialRampToValueAtTime(100, t + 1.6)
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.setValueAtTime(200, t)
    f.frequency.exponentialRampToValueAtTime(1400, t + 1.6)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.18, t + 1.2)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4)
    o.connect(f).connect(g).connect(this.sfxBus)
    o.start(t)
    o.stop(t + 2.5)
  }
  sfx_buzz(at = 0) {
    const t = this.t(at)
    for (let i = 0; i < 3; i++) this.osc('square', 100, t + i * 0.07, 0.03, 0.05)
    this.noise(t, 0.2, { freq: 6000, q: 3, peak: 0.04 })
  }
  sfx_stinger(at = 0) {
    const t = this.t(at)
    ;[261.6, 329.6, 392, 523.3, 659.3].forEach((f, i) => {
      this.osc('sawtooth', f, t, 1.6, 0.07, { attack: 0.01, detune: i * 3 })
      this.osc('triangle', f * 2, t + 0.02, 1.2, 0.04)
    })
    this.osc('sine', 65, t, 1.4, 0.6)
    this.noise(t, 1.5, { type: 'highpass', freq: 6000, q: 0.5, peak: 0.18 })
  }
  sfx_coin(at = 0) {
    const t = this.t(at)
    this.osc('sine', 2093, t, 0.25, 0.2)
    this.osc('sine', 3136, t + 0.06, 0.35, 0.15)
    for (let i = 0; i < 4; i++) this.noise(t + 0.15 + i * 0.05, 0.015, { freq: 5000, q: 6, peak: 0.2 - i * 0.04 })
  }
  sfx_tick(at = 0) {
    const t = this.t(at)
    this.noise(t, 0.012, { freq: 5200, q: 5, peak: 0.3 })
  }
  sfx_correct(at = 0) {
    const t = this.t(at)
    ;[523.3, 659.3, 784, 1046.5].forEach((f, i) => this.osc('triangle', f, t + i * 0.07, 0.35, 0.22))
    this.osc('sine', 2093, t + 0.28, 0.6, 0.08)
  }
  sfx_wrong(at = 0) {
    const t = this.t(at)
    this.osc('square', 196, t, 0.18, 0.08)
    this.osc('square', 147, t + 0.17, 0.35, 0.08)
  }
  sfx_drumroll(dur = 1.6, at = 0) {
    const t0 = this.t(at)
    const n = Math.floor(dur * 26)
    for (let i = 0; i < n; i++) {
      const k = i / n
      this.noise(t0 + i / 26 + Math.random() * 0.006, 0.05, { freq: 1800, q: 0.8, peak: 0.06 + k * 0.22 })
    }
  }
  sfx_cymbal(at = 0) {
    const t = this.t(at)
    this.noise(t, 1.8, { type: 'highpass', freq: 5000, q: 0.4, peak: 0.35 })
    this.osc('sine', 80, t, 0.4, 0.4)
  }
  sfx_fanfare(at = 0) {
    const t = this.t(at)
    const chords = [
      [0, [392, 493.9, 587.3]],
      [0.18, [392, 493.9, 587.3]],
      [0.36, [392, 493.9, 587.3]],
      [0.6, [523.3, 659.3, 784]],
      [1.2, [440, 554.4, 659.3]],
      [1.5, [587.3, 740, 880]],
      [1.85, [523.3, 659.3, 784, 1046.5]],
    ]
    chords.forEach(([dt, fs], ci) => {
      const len = ci === chords.length - 1 ? 2.2 : ci === 3 ? 0.5 : 0.16
      fs.forEach((f, i) => {
        this.osc('sawtooth', f, t + dt, len, 0.06, { attack: 0.02, detune: (i - 1) * 6 })
        this.osc('square', f / 2, t + dt, len, 0.03, { attack: 0.02 })
      })
    })
    this.sfx_cymbal(at + 1.85)
  }

  // ───────── Muziek ─────────
  stopMusic(fade = 0.25) {
    this.clipToken = (this.clipToken ?? 0) + 1 // lopende laad-/startopdracht annuleren
    this.stopCrackle()
    if (this.musicStop) {
      this.musicStop(fade)
      this.musicStop = null
    }
  }

  /**
   * Speel een fragment van een nummer. Nummer 1 gebruikt het lokaal gekozen bestand
   * (indien geladen); andere nummers krijgen een originele testmelodie.
   * @returns {Promise<void>} resolved wanneer het fragment klaar is
   */
  async playSong(song, kind = 'intro', dur = 8) {
    await this.unlock()
    this.stopMusic(0.05)
    if (!this.enabled) return
    if (song.id === 0 && this.userFile) {
      const D = this.userFile.duration
      const start = kind === 'intro' ? 0 : Math.min(D - dur, D * 0.2)
      try {
        await this.engine.play({
          start,
          end: Math.min(D, start + dur),
          method: 'tape',
          rate: 1,
          semitones: 0,
          reverse: false,
          preservesPitch: true,
          fadeIn: kind === 'intro' ? 0.05 : 0.4,
          fadeOut: 0.8,
        })
        this.musicStop = () => this.engine.stop()
        return
      } catch {
        /* val terug op testmelodie */
      }
    }
    this.musicStop = this.synthTune(song, kind, dur)
  }

  // ───────── Voorbereide quiz: echte fragmenten ─────────
  /**
   * Bestand van een nummer decoderen (alleen dit ene nummer staat gedecodeerd in het
   * geheugen; het vorige wordt vrijgegeven). `getBlob` haalt het bestand uit IndexedDB.
   */
  async loadClip(key, getBlob) {
    await this.unlock()
    if (this.clipKey === key && this.engine.buffer) return
    if (this.clipLoading?.key === key) return this.clipLoading.promise
    const promise = (async () => {
      const rec = await getBlob()
      if (!rec?.blob) throw new Error('Muziekbestand ontbreekt in de opslag')
      await this.engine.load(rec.blob)
      this.clipKey = key
    })()
    this.clipLoading = { key, promise }
    try {
      await promise
    } finally {
      if (this.clipLoading?.key === key) this.clipLoading = null
    }
  }

  /** Speel het ingestelde fragment ('quiz' of 'reveal') van een voorbereid nummer. */
  async playClip(key, getBlob, frag, kind) {
    await this.unlock()
    this.stopMusic(0.05)
    const token = this.clipToken
    if (!this.enabled || !frag) return
    await this.loadClip(key, getBlob)
    if (token !== this.clipToken) return // intussen gestopt of ander fragment gekozen
    const len = frag.end - frag.start
    const g = this.ctx.createGain()
    g.connect(this.musicBus)
    this.engine.output = g
    const h = await this.engine.play({ start: frag.start, end: frag.end, method: 'tape', rate: 1, semitones: 0, reverse: false, preservesPitch: true, ...FADES[kind](len) })
    this.engine.output = this.musicBus
    this.clipPlaying = { key, kind, startedAt: this.ctx.currentTime, len }
    this.musicStop = (fade = 0.25) => {
      const now = this.ctx.currentTime
      g.gain.cancelScheduledValues(now)
      g.gain.setValueAtTime(g.gain.value, now)
      g.gain.linearRampToValueAtTime(0, now + Math.max(0.02, fade))
      setTimeout(() => {
        h.stop()
        g.disconnect()
      }, Math.max(0.02, fade) * 1000 + 60)
      this.clipPlaying = null
    }
  }

  /** Originele testmelodie op basis van het zaadje van het nummer. */
  synthTune(song, kind, dur) {
    const ctx = this.ctx
    const r = rng(song.seed)
    const bus = ctx.createGain()
    bus.gain.value = 0.0001
    bus.connect(this.musicBus)
    const t0 = ctx.currentTime + 0.05
    bus.gain.setValueAtTime(0.0001, t0)
    bus.gain.exponentialRampToValueAtTime(1, t0 + 0.15)
    bus.gain.setValueAtTime(1, t0 + dur - 0.8)
    bus.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

    const bpm = 92 + Math.floor(r() * 40)
    const beat = 60 / bpm
    const root = 196 * Math.pow(2, Math.floor(r() * 7) / 12)
    const minor = r() < 0.4
    const scale = minor ? [0, 3, 5, 7, 10, 12, 15] : [0, 2, 4, 7, 9, 12, 14]
    const prog = minor ? [0, 8, 3, 10] : [0, 5, 9, 7]
    const hz = (semi) => root * Math.pow(2, semi / 12)
    const bright = kind === 'chorus'
    // Melodiepatroon van 8 achtsten, per akkoord licht gevarieerd
    const motif = Array.from({ length: 8 }, () => (r() < 0.2 ? null : scale[Math.floor(r() * scale.length)]))

    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = bright ? 3200 : 1600
    lp.connect(bus)

    const nodes = []
    const note = (type, f, t, len, peak, dest = lp) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.type = type
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(peak, t + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t + len)
      o.connect(g).connect(dest)
      o.start(t)
      o.stop(t + len + 0.05)
      nodes.push(o)
    }
    const hit = (t, freq, peak, len, type = 'highpass') => {
      const s = ctx.createBufferSource()
      s.buffer = this.noiseBuf
      const f = ctx.createBiquadFilter()
      f.type = type
      f.frequency.value = freq
      const g = ctx.createGain()
      g.gain.setValueAtTime(peak, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + len)
      s.connect(f).connect(g).connect(bus)
      s.start(t, Math.random())
      s.stop(t + len + 0.02)
      nodes.push(s)
    }

    const bars = Math.ceil(dur / (beat * 4))
    for (let b = 0; b < bars; b++) {
      const chord = prog[b % prog.length]
      const tb = t0 + b * beat * 4
      for (let s = 0; s < 8; s++) {
        const ts = tb + s * beat * 0.5
        if (ts > t0 + dur) break
        // bas
        if (s % 2 === 0) note('triangle', hz(chord - 12), ts, beat * 0.45, 0.35)
        // melodie
        const m = motif[(s + b * (bright ? 3 : 1)) % 8]
        if (m !== null && (bright || s % 2 === 0 || r() < 0.5)) {
          note('square', hz(chord + m + (bright ? 12 : 0)), ts, beat * 0.4, bright ? 0.07 : 0.06)
        }
        // akkoord-pad op de tel
        if (s === 0) [0, 4 - (minor ? 1 : 0), 7].forEach((iv) => note('sawtooth', hz(chord + iv), ts, beat * 3.6, 0.025))
        // drums
        if (s % 4 === 0) {
          note('sine', 110, ts, 0.18, 0.6, bus)
        }
        if (s % 4 === 2) hit(ts, 1500, bright ? 0.3 : 0.2, 0.12, 'bandpass')
        hit(ts, 7000, 0.07, 0.04)
      }
    }
    return (fade = 0.2) => {
      const now = ctx.currentTime
      bus.gain.cancelScheduledValues(now)
      bus.gain.setValueAtTime(bus.gain.value, now)
      bus.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.02, fade))
      setTimeout(() => {
        nodes.forEach((n) => {
          try {
            n.stop()
          } catch {
            /* al gestopt */
          }
        })
        bus.disconnect()
      }, (fade + 0.1) * 1000)
    }
  }
}

export const audio = new DemoAudio()
