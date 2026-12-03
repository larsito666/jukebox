// Audio-editor voor de twee fragmenten van een nummer: echte waveform, sleepbare begin-
// en eindmarkeringen, zoomen, numerieke invoer en afspelen via de AudioEngine uit fase 1.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FADES, MIN_FRAGMENT, clampFragment, fmt, parseTime, round2 } from './quiz.js'

export const KINDS = {
  quiz: { label: 'Quizfragment', hint: 'fase 1 · wat de teams moeten herkennen', color: '#e6b450', defaultLen: 2 },
  reveal: { label: 'Onthullingsfragment', hint: 'fase 2 · speelt door tijdens onthulling, tijdlijn en tussenstand', color: '#e8708a', defaultLen: 25 },
}
const PEAK_RATE = 200 // buckets per seconde
const HANDLE_PX = 8

/** Min/max per 1/200 s over alle kanalen (eenmalig per geopend nummer). */
function computePeaks(buffer) {
  const sr = buffer.sampleRate
  const per = Math.max(1, Math.floor(sr / PEAK_RATE))
  const n = Math.ceil(buffer.length / per)
  const min = new Float32Array(n)
  const max = new Float32Array(n)
  const chans = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c))
  for (let b = 0; b < n; b++) {
    let lo = 1
    let hi = -1
    const end = Math.min(buffer.length, (b + 1) * per)
    for (const ch of chans) {
      for (let i = b * per; i < end; i++) {
        const v = ch[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
    min[b] = lo
    max[b] = hi
  }
  return { min, max, per }
}

export default function FragmentEditor({ buffer, engine, fragments, active, setActive, onChange }) {
  const duration = buffer.duration
  const peaks = useMemo(() => computePeaks(buffer), [buffer])
  const wrapRef = useRef(null)
  const canvasRef = useRef(null)
  const overRef = useRef(null)
  const [width, setWidth] = useState(800)
  const [view, setView] = useState([0, duration])
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(null) // null | 'full' | 'fragment'
  const [pos, setPos] = useState(null)
  const [hover, setHover] = useState(null)
  const [withFades, setWithFades] = useState(true)
  const drag = useRef(null)
  const frag = fragments[active]
  const st = useRef({})
  st.current = { view, cursor, pos, fragments, active, hover, width }

  useEffect(() => {
    setView([0, duration])
    setCursor(0)
  }, [buffer, duration])

  // Breedte volgen
  useEffect(() => {
    const ro = new ResizeObserver(() => setWidth(wrapRef.current?.clientWidth || 800))
    ro.observe(wrapRef.current)
    return () => ro.disconnect()
  }, [])

  // ───── Afspelen ─────
  const stop = useCallback(() => {
    engine.stop()
    setPlaying(null)
    setPos(null)
  }, [engine])
  useEffect(() => () => engine.stop(), [engine])
  useEffect(() => {
    engine.onEnded = () => {
      setPlaying(null)
      setPos(null)
    }
    return () => (engine.onEnded = null)
  }, [engine])

  const play = async (kind) => {
    const f = kind === 'fragment' ? frag : { start: cursor, end: duration }
    if (!f || f.end - f.start < 0.01) return
    const fades = kind === 'fragment' && withFades ? FADES[active](f.end - f.start) : { fadeIn: 0, fadeOut: 0 }
    await engine.play({ start: f.start, end: f.end, method: 'tape', rate: 1, semitones: 0, reverse: false, ...fades })
    setPlaying(kind)
  }

  // Afspeelpositie volgen en de weergave meeschuiven
  useEffect(() => {
    if (!playing) return
    let raf
    const loop = () => {
      const p = engine.position()
      if (p != null) {
        setPos(p)
        const [a, b] = st.current.view
        if (p > b || p < a) {
          const span = b - a
          const na = Math.max(0, Math.min(duration - span, p - span * 0.1))
          setView([na, na + span])
        }
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, engine, duration])

  // ───── Fragment wijzigen ─────
  const setFrag = (f) => onChange(active, f ? clampFragment(f, duration) : null)
  // exacte afspeelpositie uit de engine (niet de schermweergave, die een frame achterloopt)
  const here = () => (playing ? (engine.position() ?? pos ?? cursor) : cursor)
  const setStartHere = () => {
    const p = round2(here())
    const len = KINDS[active].defaultLen
    setFrag({ start: p, end: frag && frag.end > p + MIN_FRAGMENT ? frag.end : Math.min(duration, p + len) })
  }
  const setEndHere = () => {
    const p = round2(here())
    const len = KINDS[active].defaultLen
    setFrag({ start: frag && frag.start < p - MIN_FRAGMENT ? frag.start : Math.max(0, p - len), end: p })
  }

  // ───── Zoom ─────
  const zoom = (factor, around = (view[0] + view[1]) / 2) => {
    const span = Math.min(duration, Math.max(0.5, (view[1] - view[0]) * factor))
    const k = (around - view[0]) / (view[1] - view[0] || 1)
    let a = around - span * k
    a = Math.max(0, Math.min(duration - span, a))
    setView([a, a + span])
  }
  const fitFragment = () => {
    if (!frag) return
    const pad = Math.max(0.3, (frag.end - frag.start) * 0.25)
    const a = Math.max(0, frag.start - pad)
    const b = Math.min(duration, frag.end + pad)
    setView([a, b])
  }

  // ───── Tekenen ─────
  const toX = (t, v = view, w = width) => ((t - v[0]) / (v[1] - v[0])) * w
  const toT = (x, v = view, w = width) => v[0] + (x / w) * (v[1] - v[0])

  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = width
    const H = 190
    c.width = W * dpr
    c.height = H * dpr
    c.style.height = `${H}px`
    const g = c.getContext('2d')
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = '#100b08'
    g.fillRect(0, 0, W, H)
    const top = 20
    const mid = top + (H - top) / 2
    const amp = (H - top) / 2 - 6
    const [a, b] = view
    // Fragmenten (inactief eerst, gedempt)
    for (const kind of ['quiz', 'reveal'].sort((x) => (x === active ? 1 : -1))) {
      const f = fragments[kind]
      if (!f) continue
      const x0 = toX(f.start)
      const x1 = toX(f.end)
      g.fillStyle = hexA(KINDS[kind].color, kind === active ? 0.2 : 0.08)
      g.fillRect(x0, top, Math.max(1, x1 - x0), H - top)
      if (kind === active) {
        g.fillStyle = KINDS[kind].color
        for (const x of [x0, x1]) {
          g.fillRect(x - 1, top, 2, H - top)
          g.fillRect(x - 5, top, 10, 14) // greep
        }
      }
    }
    // Waveform
    const secPerPx = (b - a) / W
    const raw = secPerPx * buffer.sampleRate < peaks.per * 2
    const ch = raw ? Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)) : null
    const inFrag = (t, kind) => fragments[kind] && t >= fragments[kind].start && t <= fragments[kind].end
    for (let x = 0; x < W; x++) {
      const t0 = a + x * secPerPx
      const t1 = t0 + secPerPx
      let lo = 0
      let hi = 0
      if (raw) {
        const i0 = Math.max(0, Math.floor(t0 * buffer.sampleRate))
        const i1 = Math.min(buffer.length, Math.max(i0 + 1, Math.ceil(t1 * buffer.sampleRate)))
        lo = 1
        hi = -1
        for (const c of ch)
          for (let i = i0; i < i1; i++) {
            if (c[i] < lo) lo = c[i]
            if (c[i] > hi) hi = c[i]
          }
        if (lo > hi) lo = hi = 0
      } else {
        const b0 = Math.floor((t0 * buffer.sampleRate) / peaks.per)
        const b1 = Math.max(b0 + 1, Math.ceil((t1 * buffer.sampleRate) / peaks.per))
        lo = 1
        hi = -1
        for (let i = Math.max(0, b0); i < Math.min(peaks.min.length, b1); i++) {
          if (peaks.min[i] < lo) lo = peaks.min[i]
          if (peaks.max[i] > hi) hi = peaks.max[i]
        }
        if (lo > hi) lo = hi = 0
      }
      const tm = (t0 + t1) / 2
      g.fillStyle = inFrag(tm, active) ? KINDS[active].color : inFrag(tm, active === 'quiz' ? 'reveal' : 'quiz') ? '#b9a48c' : '#7d6c5c'
      g.fillRect(x, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp))
    }
    // Tijdlijn bovenaan
    g.fillStyle = '#1b130e'
    g.fillRect(0, 0, W, top)
    const step = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => (s / (b - a)) * W >= 70) ?? 60
    g.fillStyle = '#a8957f'
    g.font = '10px system-ui, sans-serif'
    for (let t = Math.ceil(a / step) * step; t <= b; t += step) {
      const x = toX(t)
      g.fillRect(x, top - 6, 1, 6)
      g.fillText(fmt(t, step < 0.1 ? 2 : step < 1 ? 1 : 0), x + 3, 12)
    }
    // Cursor en afspeelpunt
    const cx = toX(cursor)
    g.fillStyle = 'rgba(255,255,255,0.55)'
    g.fillRect(cx, top, 1, H - top)
    if (pos != null) {
      g.fillStyle = '#ffffff'
      g.fillRect(toX(pos) - 0.5, 0, 2, H)
    }
    if (hover != null && !drag.current) {
      g.fillStyle = 'rgba(255,255,255,0.18)'
      g.fillRect(toX(hover), top, 1, H - top)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, width, fragments, active, cursor, pos, hover, peaks, buffer])

  // Overzicht (heel nummer) met zichtbaar venster
  useEffect(() => {
    const c = overRef.current
    if (!c) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const W = width
    const H = 34
    c.width = W * dpr
    c.height = H * dpr
    c.style.height = `${H}px`
    const g = c.getContext('2d')
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = '#0c0806'
    g.fillRect(0, 0, W, H)
    const full = [0, duration]
    for (const kind of ['quiz', 'reveal']) {
      const f = fragments[kind]
      if (!f) continue
      g.fillStyle = hexA(KINDS[kind].color, 0.45)
      g.fillRect(toX(f.start, full), 0, Math.max(2, toX(f.end, full) - toX(f.start, full)), H)
    }
    const bucketsPerPx = peaks.min.length / W
    g.fillStyle = '#6d5d4e'
    for (let x = 0; x < W; x++) {
      let hi = 0
      for (let i = Math.floor(x * bucketsPerPx); i < Math.floor((x + 1) * bucketsPerPx); i++) hi = Math.max(hi, peaks.max[i], -peaks.min[i])
      g.fillRect(x, H / 2 - hi * (H / 2 - 2), 1, Math.max(1, hi * (H - 4)))
    }
    g.strokeStyle = '#f7e3b5'
    g.lineWidth = 1
    g.strokeRect(toX(view[0], full) + 0.5, 0.5, Math.max(3, toX(view[1], full) - toX(view[0], full)) - 1, H - 1)
    if (pos != null) {
      g.fillStyle = '#fff'
      g.fillRect(toX(pos, full), 0, 1, H)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, fragments, view, pos, peaks, duration])

  // ───── Muis ─────
  const xOf = (e) => e.clientX - canvasRef.current.getBoundingClientRect().left
  const onDown = (e) => {
    const x = xOf(e)
    const t = toT(x)
    try {
      canvasRef.current.setPointerCapture(e.pointerId)
    } catch {
      /* geen actieve aanwijzer (bijv. pen/simulatie) */
    }
    let mode = 'create'
    if (frag) {
      if (Math.abs(x - toX(frag.start)) <= HANDLE_PX) mode = 'start'
      else if (Math.abs(x - toX(frag.end)) <= HANDLE_PX) mode = 'end'
      else if (t > frag.start && t < frag.end) mode = 'move'
    }
    drag.current = { mode, x0: x, t0: t, orig: frag, moved: false }
  }
  const onMove = (e) => {
    const x = xOf(e)
    const t = Math.max(0, Math.min(duration, toT(x)))
    setHover(t)
    const d = drag.current
    if (!d) {
      const near = frag && (Math.abs(x - toX(frag.start)) <= HANDLE_PX || Math.abs(x - toX(frag.end)) <= HANDLE_PX)
      canvasRef.current.style.cursor = near ? 'ew-resize' : frag && t > frag.start && t < frag.end ? 'grab' : 'crosshair'
      return
    }
    if (Math.abs(x - d.x0) < 3 && !d.moved) return
    d.moved = true
    const r = round2(t)
    if (d.mode === 'start') setFrag({ start: Math.min(r, d.orig.end - MIN_FRAGMENT), end: d.orig.end })
    else if (d.mode === 'end') setFrag({ start: d.orig.start, end: Math.max(r, d.orig.start + MIN_FRAGMENT) })
    else if (d.mode === 'move') {
      const len = d.orig.end - d.orig.start
      const s = Math.max(0, Math.min(duration - len, d.orig.start + (t - d.t0)))
      setFrag({ start: round2(s), end: round2(s + len) })
    } else setFrag({ start: Math.min(round2(d.t0), r), end: Math.max(round2(d.t0), r, Math.min(round2(d.t0), r) + MIN_FRAGMENT) })
  }
  const onUp = () => {
    const d = drag.current
    drag.current = null
    if (d && !d.moved) {
      // klik: afspeelpunt hierheen (tijdens afspelen direct verder vanaf hier)
      const t = round2(d.t0)
      setCursor(t)
      if (playing === 'full') {
        engine.play({ start: t, end: duration, method: 'tape', rate: 1, semitones: 0, reverse: false, fadeIn: 0, fadeOut: 0 })
      }
    }
  }
  const onWheel = (e) => {
    e.preventDefault()
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const span = view[1] - view[0]
      const d = ((e.shiftKey ? e.deltaY : e.deltaX) / width) * span
      const a = Math.max(0, Math.min(duration - span, view[0] + d))
      setView([a, a + span])
    } else zoom(e.deltaY > 0 ? 1.25 : 0.8, toT(xOf(e)))
  }
  useEffect(() => {
    const c = canvasRef.current
    c.addEventListener('wheel', onWheel, { passive: false })
    return () => c.removeEventListener('wheel', onWheel)
  })
  const onOverview = (e) => {
    const r = overRef.current.getBoundingClientRect()
    const t = ((e.clientX - r.left) / r.width) * duration
    const span = view[1] - view[0]
    const a = Math.max(0, Math.min(duration - span, t - span / 2))
    setView([a, a + span])
  }

  // ───── Sneltoetsen ─────
  const keys = useRef()
  keys.current = (e) => {
    if (e.target?.closest?.('input, textarea, select, button') && e.code === 'Space' && e.target.tagName === 'BUTTON') return
    if (e.target?.closest?.('input, textarea, select')) return
    if (e.code === 'Space') {
      e.preventDefault()
      playing ? stop() : play('full')
    } else if (e.key === 'f' || e.key === 'F') play('fragment')
    else if (e.key === 'i' || e.key === 'I') setStartHere()
    else if (e.key === 'o' || e.key === 'O') setEndHere()
    else if (e.key === 'Escape') stop()
    else if (e.key === 'z' || e.key === 'Z') fitFragment()
  }
  useEffect(() => {
    const h = (e) => keys.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const len = frag ? frag.end - frag.start : 0
  const span = view[1] - view[0]
  return (
    <div className="fe">
      <div className="fe-tabs">
        {Object.entries(KINDS).map(([k, v]) => {
          const f = fragments[k]
          return (
            <button key={k} className={`fe-tab ${k === active ? 'on' : ''}`} style={{ '--c': v.color }} onClick={() => setActive(k)}>
              <b>{v.label}</b>
              <span>{f ? `${fmt(f.start)} – ${fmt(f.end)} · ${(f.end - f.start).toFixed(2)} s` : 'nog niet ingesteld'}</span>
              <small>{v.hint}</small>
            </button>
          )
        })}
      </div>

      <div className="fe-wave" ref={wrapRef}>
        <canvas ref={canvasRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => setHover(null)} style={{ width: '100%' }} />
        <canvas ref={overRef} className="fe-over" onPointerDown={onOverview} onPointerMove={(e) => e.buttons && onOverview(e)} style={{ width: '100%' }} />
        {!frag && <div className="fe-empty">Sleep over de golfvorm om het {KINDS[active].label.toLowerCase()} te kiezen, of gebruik “Start hier” tijdens het afspelen</div>}
      </div>

      <div className="fe-bar">
        <div className="fe-group">
          <button className="pbtn" onClick={() => (playing === 'full' ? stop() : play('full'))} title="Spatiebalk">
            {playing === 'full' ? '❚❚ Pauze' : '▶ Afspelen'}
          </button>
          <button className="pbtn accent" style={{ '--c': KINDS[active].color }} onClick={() => play('fragment')} disabled={!frag} title="F">
            {playing === 'fragment' ? '↻ Opnieuw' : '▶ Fragment'}
          </button>
          <button className="pbtn" onClick={stop} disabled={!playing} title="Esc">
            ■ Stop
          </button>
          <span className="fe-time">{fmt(pos ?? cursor)}</span>
        </div>
        <div className="fe-group">
          <button className="pbtn" onClick={setStartHere} title="I">
            ⇤ Start hier
          </button>
          <button className="pbtn" onClick={setEndHere} title="O">
            Eind hier ⇥
          </button>
        </div>
        <div className="fe-group">
          <button className="pbtn small" onClick={() => zoom(2)} title="Uitzoomen">
            −
          </button>
          <span className="fe-zoom">{span < 10 ? `${span.toFixed(1)} s` : fmt(span, 0)} in beeld</span>
          <button className="pbtn small" onClick={() => zoom(0.5, frag ? (frag.start + frag.end) / 2 : cursor)} title="Inzoomen">
            +
          </button>
          <button className="pbtn small" onClick={fitFragment} disabled={!frag} title="Z">
            Fragment
          </button>
          <button className="pbtn small" onClick={() => setView([0, duration])}>
            Heel nummer
          </button>
        </div>
      </div>

      <div className="fe-fields">
        <TimeField label="Start" value={frag?.start} onChange={(v) => setFrag({ start: v, end: frag ? Math.max(frag.end, v + MIN_FRAGMENT) : Math.min(duration, v + KINDS[active].defaultLen) })} />
        <TimeField label="Eind" value={frag?.end} onChange={(v) => setFrag({ start: frag ? Math.min(frag.start, v - MIN_FRAGMENT) : Math.max(0, v - KINDS[active].defaultLen), end: v })} />
        <div className="fe-dur" style={{ '--c': KINDS[active].color }}>
          <span>Duur</span>
          <b>{frag ? `${len.toFixed(2)} s` : '–'}</b>
        </div>
        <label className="fe-check">
          <input type="checkbox" checked={withFades} onChange={(e) => setWithFades(e.target.checked)} /> fragment met in-/uitfaden zoals in het spel
        </label>
        {frag && (
          <button className="pbtn small ghost" onClick={() => setFrag(null)}>
            Fragment wissen
          </button>
        )}
      </div>
      <p className="fe-keys">Sneltoetsen: spatie afspelen/pauze · F fragment · I start · O eind · Z zoom op fragment · Esc stop · scrollwiel zoomen · shift + scrollwiel schuiven · klik = afspeelpunt</p>
    </div>
  )
}

function TimeField({ label, value, onChange }) {
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editing) setText(value == null ? '' : fmt(value))
  }, [value, editing])
  const commit = () => {
    setEditing(false)
    const v = parseTime(text)
    if (v != null) onChange(round2(v))
  }
  const nudge = (d) => value != null && onChange(round2(value + d))
  return (
    <div className="tf">
      <span>{label}</span>
      <button className="pbtn tiny" onClick={() => nudge(-0.1)} disabled={value == null} title="−0,1 s">
        −0,1
      </button>
      <input
        value={text}
        placeholder="m:ss.cc"
        onFocus={() => setEditing(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            nudge((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1 : 0.1))
          }
        }}
      />
      <button className="pbtn tiny" onClick={() => nudge(0.1)} disabled={value == null} title="+0,1 s">
        +0,1
      </button>
    </div>
  )
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`
}
