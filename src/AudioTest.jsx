import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioEngine } from './audio/engine.js'
import { readMetadata } from './audio/metadata.js'
import { clampFragment, formatTime, QUIZ_STEPS, randomStart } from './audio/dsp.js'

const LENGTHS = [1, 3, 5, 10, 15, 30]
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
const METHODS = [
  { id: 'tape', label: 'Web Audio – tape', hint: 'Snelheid verandert toonhoogte mee. Toonhoogte-schuif verandert ook de snelheid.' },
  { id: 'wsola', label: 'Web Audio – WSOLA', hint: 'Eigen time-stretch: snelheid en toonhoogte los van elkaar. Kort rekenwerk vooraf.' },
  { id: 'media', label: '<audio>-element (native)', hint: 'Browser regelt snelheid; preservesPitch aan/uit. Geen omkeren of toonhoogte-schuif.' },
]

function detectSupport() {
  const a = document.createElement('audio')
  const can = (t) => a.canPlayType(t) || 'nee'
  return {
    m4a: can('audio/mp4; codecs="mp4a.40.2"'),
    mp3: can('audio/mpeg'),
    wav: can('audio/wav'),
    preservesPitch:
      'preservesPitch' in a ? 'ja' : 'webkitPreservesPitch' in a ? 'ja (webkit-prefix)' : 'mozPreservesPitch' in a ? 'ja (moz-prefix)' : 'nee',
    audioSession: 'audioSession' in navigator ? 'ja' : 'nee',
    webAudio: window.AudioContext ? 'ja' : window.webkitAudioContext ? 'ja (webkit-prefix)' : 'nee',
    ua: navigator.userAgent,
  }
}

export default function AudioTest() {
  const [logLines, setLogLines] = useState([])
  const log = useCallback((msg) => {
    const t = new Date().toLocaleTimeString('nl-NL')
    setLogLines((l) => [`${t}  ${msg}`, ...l].slice(0, 200))
  }, [])

  const engineRef = useRef(null)
  if (!engineRef.current) engineRef.current = new AudioEngine(log)
  const engine = engineRef.current
  // Alleen in ontwikkelmodus: engine bereikbaar maken voor automatische tests in de browserconsole.
  if (import.meta.env.DEV) window.__jukeboxEngine = engine

  const [support] = useState(detectSupport)
  const [fileName, setFileName] = useState(null)
  const [meta, setMeta] = useState(null)
  const [duration, setDuration] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(5)
  const [method, setMethod] = useState('tape')
  const [rate, setRate] = useState(1)
  const [semitones, setSemitones] = useState(0)
  const [reverse, setReverse] = useState(false)
  const [preservesPitch, setPreservesPitch] = useState(true)
  const [fadeIn, setFadeIn] = useState(0)
  const [fadeOut, setFadeOut] = useState(0)

  const [playing, setPlaying] = useState(false)
  const [pos, setPos] = useState(null)
  const lastPlay = useRef(null)

  const [quizHidden, setQuizHidden] = useState(false)
  const [quizStart, setQuizStart] = useState(0)
  const [quizStep, setQuizStep] = useState(0)

  // Voortgangsweergave
  useEffect(() => {
    if (!playing) return
    let raf
    const loop = () => {
      setPos(engine.position())
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playing, engine])

  useEffect(() => {
    engine.onEnded = ({ measured, expected, method, overshoot, manual }) => {
      if (manual) return log(`Handmatig gestopt [${method}] na ${measured.toFixed(2)} s`)
      setPlaying(false)
      setPos(null)
      const diff = Math.round((measured - expected) * 1000)
      log(
        `Einde [${method}]: verwacht ${expected.toFixed(2)} s, gemeten ${measured.toFixed(2)} s ` +
          `(${diff >= 0 ? '+' : ''}${diff} ms)` +
          (overshoot !== undefined ? `, gestopt op ${Math.round(overshoot * 1000)} ms na eindtijd` : ''),
      )
    }
  }, [engine, log])

  async function onFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    setLoading(true)
    setMeta(null)
    setFileName(file.name)
    log(`Bestand gekozen: ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB, type "${file.type || 'onbekend'}")`)
    try {
      const [m] = await Promise.all([
        readMetadata(file).catch((err) => {
          log(`Metadata lezen mislukt: ${err.message}`)
          return null
        }),
        engine.load(file),
      ])
      if (m) {
        setMeta(m)
        log(
          `Metadata gelezen in ${m.parseMs} ms: ${m.container ?? '?'} / ${m.codec ?? '?'}` +
            `${m.bitrate ? `, ${m.bitrate} kbps` : ''}, hoes: ${m.coverUrl ? `${m.coverType} via ${m.coverSource}` : 'geen'}`,
        )
        m.notes.forEach((n) => log(`Metadata-opmerking: ${n}`))
      }
      setDuration(engine.duration)
      setStart(0)
      setEnd(Math.min(5, engine.duration))
    } catch (err) {
      setError(`Kon bestand niet decoderen: ${err?.message || err}`)
      log(`FOUT bij decoderen: ${err?.message || err}`)
    } finally {
      setLoading(false)
    }
  }

  async function play(s, en) {
    const f = clampFragment(s, en, duration)
    const opts = { start: f.start, end: f.end, method, rate, semitones, reverse, preservesPitch, fadeIn, fadeOut }
    lastPlay.current = opts
    try {
      setError(null)
      await engine.play(opts)
      setPlaying(true)
      log(
        `Start [${method}] ${formatTime(f.start)}–${formatTime(f.end)}, ${rate}x` +
          `${semitones ? `, ${semitones > 0 ? '+' : ''}${semitones} halve tonen` : ''}` +
          `${reverse ? ', achterstevoren' : ''}${method === 'media' ? `, preservesPitch ${preservesPitch ? 'aan' : 'uit'}` : ''}` +
          `${fadeIn || fadeOut ? `, fade ${fadeIn}/${fadeOut} s` : ''}`,
      )
    } catch (err) {
      setError(err.message)
      log(`FOUT: ${err.message}`)
    }
  }

  function replay() {
    if (lastPlay.current) play(lastPlay.current.start, lastPlay.current.end)
  }

  function stop() {
    engine.stop()
    setPlaying(false)
    setPos(null)
  }

  function playLength(len) {
    const e = Math.min(duration, start + len)
    setEnd(Number(e.toFixed(1)))
    play(start, e)
  }

  function playRandom() {
    const len = Math.max(0.5, end - start || 5)
    const s = randomStart(duration, len)
    setStart(s)
    setEnd(Number((s + len).toFixed(1)))
    play(s, s + len)
  }

  function newQuizRound() {
    const s = randomStart(duration, QUIZ_STEPS[QUIZ_STEPS.length - 1])
    setQuizStart(s)
    setQuizStep(0)
    setQuizHidden(true)
    log(`Nieuwe quizronde (startpunt verborgen)`)
  }

  function playQuizStep(i) {
    setQuizStep(i)
    play(quizStart, quizStart + QUIZ_STEPS[i])
  }

  const loaded = duration > 0
  const methodInfo = METHODS.find((m) => m.id === method)
  const showMeta = !quizHidden

  return (
    <main className="audiotest">
      <p className="backlink"><a href="#/voorbereiding">← Terug naar de voorbereiding</a></p>
      <h1>Jukebox – Audio Proof of Concept</h1>
      <p className="note">
        Alles wordt lokaal in deze browser verwerkt. Het muziekbestand wordt nergens naartoe gestuurd.
      </p>

      {/* 1. Bestand */}
      <section>
        <h2>1. Muziekbestand</h2>
        <input type="file" accept=".m4a,.mp3,.wav,audio/mp4,audio/mpeg,audio/wav,audio/x-m4a" onChange={onFile} />
        {loading && <p>Bezig met laden en decoderen…</p>}
        {error && <p className="error">{error}</p>}
        {loaded && (
          <div className="meta">
            {showMeta ? (
              <>
                {meta?.coverUrl ? <img src={meta.coverUrl} alt="Albumhoes" /> : <div className="nocover">geen hoes</div>}
                <table>
                  <tbody>
                    <tr><th>Bestand</th><td>{fileName}</td></tr>
                    <tr><th>Titel</th><td>{meta?.title ?? '–'}</td></tr>
                    <tr><th>Artiest</th><td>{meta?.artist ?? '–'}</td></tr>
                    <tr><th>Album</th><td>{meta?.album ?? '–'}</td></tr>
                    <tr><th>Jaar</th><td>{meta?.year ?? '–'}</td></tr>
                    <tr><th>Speelduur</th><td>{formatTime(duration)} ({duration.toFixed(2)} s)</td></tr>
                    <tr><th>Formaat</th><td>{[meta?.container, meta?.codec, meta?.bitrate && `${meta.bitrate} kbps`, meta?.sampleRate && `${meta.sampleRate} Hz`].filter(Boolean).join(' · ') || '–'}</td></tr>
                  </tbody>
                </table>
              </>
            ) : (
              <div className="hidden-meta">
                <div className="nocover">?</div>
                <p>Titel, artiest en hoes zijn verborgen. Speelduur: {formatTime(duration)}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Fragmenten */}
      <section className={loaded ? '' : 'disabled'}>
        <h2>2. Fragmenten</h2>
        <div className="row">
          <label>
            Start (s){' '}
            <input type="number" min="0" max={duration} step="0.1" value={start}
              onChange={(e) => setStart(Number(e.target.value))} disabled={quizHidden} />
          </label>
          <label>
            Eind (s){' '}
            <input type="number" min="0" max={duration} step="0.1" value={end}
              onChange={(e) => setEnd(Number(e.target.value))} disabled={quizHidden} />
          </label>
          <span>Lengte: {(end - start).toFixed(1)} s</span>
        </div>
        {!quizHidden && (
          <input className="wide" type="range" min="0" max={duration || 0} step="0.1" value={start}
            onChange={(e) => {
              const s = Number(e.target.value)
              const len = end - start
              setStart(s)
              setEnd(Number(Math.min(duration, s + len).toFixed(1)))
            }} />
        )}
        <div className="row">
          <button onClick={() => play(start, end)}>▶ Speel fragment</button>
          <button onClick={replay} disabled={!lastPlay.current}>↻ Opnieuw</button>
          <button onClick={stop}>■ Stop</button>
          <button onClick={playRandom}>🎲 Willekeurig fragment</button>
        </div>
        <div className="row">
          <span>Speel vanaf start:</span>
          {LENGTHS.map((l) => (
            <button key={l} onClick={() => playLength(l)}>{l} s</button>
          ))}
        </div>
        <Progress pos={pos} start={lastPlay.current?.start} end={lastPlay.current?.end} hide={quizHidden} />
      </section>

      {/* 3. Effecten */}
      <section className={loaded ? '' : 'disabled'}>
        <h2>3. Geluidseffecten</h2>
        <div className="row">
          <span>Methode:</span>
          {METHODS.map((m) => (
            <label key={m.id}>
              <input type="radio" name="method" checked={method === m.id} onChange={() => setMethod(m.id)} /> {m.label}
            </label>
          ))}
        </div>
        <p className="note">{methodInfo.hint}</p>
        <div className="row">
          <span>Snelheid:</span>
          {SPEEDS.map((s) => (
            <button key={s} className={rate === s ? 'active' : ''} onClick={() => setRate(s)}>
              {s === 1 ? 'Normaal' : `${s}x`}
            </button>
          ))}
        </div>
        <div className="row">
          <label>
            <input type="checkbox" checked={reverse} disabled={method === 'media'}
              onChange={(e) => setReverse(e.target.checked)} /> Achterstevoren
          </label>
          <label>
            <input type="checkbox" checked={preservesPitch} disabled={method !== 'media'}
              onChange={(e) => setPreservesPitch(e.target.checked)} /> Toonhoogte behouden (preservesPitch)
          </label>
        </div>
        <div className="row">
          <label>
            Toonhoogte: {semitones > 0 ? '+' : ''}{semitones} halve tonen{' '}
            <input type="range" min="-12" max="12" step="1" value={semitones} disabled={method === 'media'}
              onChange={(e) => setSemitones(Number(e.target.value))} />
          </label>
          <button onClick={() => setSemitones(0)}>reset</button>
        </div>
        <div className="row">
          <label>
            Fade-in (s){' '}
            <input type="number" min="0" max="10" step="0.5" value={fadeIn} onChange={(e) => setFadeIn(Number(e.target.value))} />
          </label>
          <label>
            Fade-out (s){' '}
            <input type="number" min="0" max="10" step="0.5" value={fadeOut} onChange={(e) => setFadeOut(Number(e.target.value))} />
          </label>
        </div>
        <p className="note">Effecten gelden voor alle afspeelknoppen, ook in de quiz. Na een wijziging opnieuw afspelen.</p>
      </section>

      {/* 4. Quiz */}
      <section className={loaded ? '' : 'disabled'}>
        <h2>4. Quizmogelijkheden</h2>
        <div className="row">
          <button onClick={newQuizRound}>Nieuwe ronde (willekeurig startpunt, verberg info)</button>
          <label>
            <input type="checkbox" checked={quizHidden} onChange={(e) => setQuizHidden(e.target.checked)} /> Titel/artiest verbergen
          </label>
        </div>
        <div className="row">
          <span>Stappen:</span>
          {QUIZ_STEPS.map((s, i) => (
            <button key={s} className={quizStep === i ? 'active' : ''} onClick={() => playQuizStep(i)}>
              {s} s
            </button>
          ))}
          <button onClick={() => playQuizStep(Math.min(quizStep + 1, QUIZ_STEPS.length - 1))}>Volgende stap →</button>
        </div>
        <div className="row">
          <button className="reveal" onClick={() => setQuizHidden(false)} disabled={!quizHidden}>
            🎉 Onthul titel, artiest en hoes
          </button>
        </div>
        {!quizHidden && <p className="note">Quizstartpunt: {formatTime(quizStart)}</p>}
      </section>

      {/* Browser / log */}
      <section>
        <h2>Browserondersteuning</h2>
        <table className="support">
          <tbody>
            <tr><th>Web Audio API</th><td>{support.webAudio}</td></tr>
            <tr><th>M4A/AAC (canPlayType)</th><td>{support.m4a}</td></tr>
            <tr><th>MP3</th><td>{support.mp3}</td></tr>
            <tr><th>WAV</th><td>{support.wav}</td></tr>
            <tr><th>preservesPitch</th><td>{support.preservesPitch}</td></tr>
            <tr><th>navigator.audioSession</th><td>{support.audioSession}</td></tr>
            <tr><th>User agent</th><td className="small">{support.ua}</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2>Log</h2>
        <button onClick={() => setLogLines([])}>Wissen</button>
        {quizHidden ? (
          <p className="note">Log verborgen tijdens de quiz (bevat bestandsnaam en tijden).</p>
        ) : (
          <pre className="log" data-testid="log">{logLines.join('\n')}</pre>
        )}
      </section>
    </main>
  )
}

function Progress({ pos, start, end, hide }) {
  if (pos == null || start == null) return <div className="progress"><div style={{ width: 0 }} /></div>
  const frac = end > start ? (pos - start) / (end - start) : 0
  return (
    <div className="progress" title={hide ? '' : formatTime(pos)}>
      <div style={{ width: `${Math.min(100, Math.max(0, frac * 100))}%` }} />
      {!hide && <span>{formatTime(pos)}</span>}
    </div>
  )
}
