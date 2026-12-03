// De jukebox: centraal visueel element van het spel.
// Opgebouwd uit HTML/CSS (geen afbeeldingen), met een CSS-3D mechaniek in de koepel:
// platenrek, grijparm, draaitafel en toonarm.
import { useEffect, useRef } from 'react'
import './jukebox.css'

export const JB_W = 360
export const JB_H = 620

// Mechaniekstanden van de actieve plaat
// rack → select (grijper naar slot) → lift (plaat omhoog, label zichtbaar) → place (op draaitafel)
// → needle (naald zakt) → play (draait) → stop
const STAGES = ['rack', 'select', 'lift', 'place', 'needle', 'play', 'stop']

export function slotCode(i) {
  return `${String.fromCharCode(65 + Math.floor(i / 5))}${(i % 5) + 1}`
}

function rackX(slot, count) {
  const spacing = count > 10 ? 13 : 17
  const width = (count - 1) * spacing
  return -width / 2 + slot * spacing
}

/**
 * @param {object} p
 * @param {'off'|'booting'|'on'|'party'} p.power
 * @param {string} p.stage           mechaniekstand (zie STAGES)
 * @param {number} p.slot            index van de actieve plaat
 * @param {Array<{color:string}>} p.records   platen in het rek
 * @param {{color:string, coverUrl?:string, text?:string}} [p.active]
 * @param {Array<{code:string,text?:string,state:string}>} p.strips  titelkaartjes
 * @param {string} [p.display]       tekst op het amberkleurige display
 * @param {() => number} [p.getLevel] audioniveau 0..1 voor de lichtpuls
 * @param {number} [p.scale]
 */
export default function Jukebox({
  power = 'on',
  stage = 'rack',
  slot = -1,
  records = [],
  active,
  strips = [],
  display = '',
  getLevel,
  scale = 1,
  keys = [],
}) {
  const rootRef = useRef(null)

  // Lichtpuls op het ritme van de muziek
  useEffect(() => {
    if (!getLevel) return
    let raf
    let smooth = 0
    const loop = () => {
      const l = Math.min(1, Math.max(0, getLevel() || 0))
      smooth = smooth * 0.75 + l * 0.25
      rootRef.current?.style.setProperty('--lvl', smooth.toFixed(3))
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [getLevel])

  const count = Math.max(records.length, 1)
  const sx = slot >= 0 ? rackX(slot, count) : 0
  const stageIdx = STAGES.indexOf(stage)
  const recordOut = slot >= 0 && stageIdx >= STAGES.indexOf('lift') && stage !== 'stop'

  return (
    <div className="jb-frame" style={{ width: JB_W * scale, height: JB_H * scale }}>
      <div
        ref={rootRef}
        className={`jb power-${power} stage-${stage}`}
        style={{ transform: `scale(${scale})`, '--sx': `${sx}px` }}
      >
        <div className="jb-shadow" />
        {/* Bubbelbuizen aan de zijkanten */}
        <BubbleTube side="left" />
        <BubbleTube side="right" />

        <div className="jb-cabinet">
          <div className="jb-grain" />
        </div>
        <div className="jb-chrome-arch" />
        <div className="jb-neon-arch" />
        <div className="jb-neon-arch jb-neon-arch-inner" />

        {/* Koepel met mechaniek */}
        <div className="jb-dome">
          <div className="dome-rays" />
          <div className="dome-light" />
          <div className="scene">
            {/* Platenrek */}
            <div className="rack-rail" />
            <div className="rack">
              {records.map((r, i) => (
                <div
                  key={i}
                  className={`rack-disc ${i === slot ? 'selected' : ''} ${i === slot && recordOut ? 'gone' : ''}`}
                  style={{ '--x': `${rackX(i, count)}px`, '--label': r.color }}
                >
                  <div className="disc-label" />
                </div>
              ))}
            </div>
            {/* Grijper */}
            <div className="carriage-rail" />
            <div className="carriage">
              <div className="carriage-arm" />
              <div className="carriage-claw" />
            </div>
            {/* Draaitafel */}
            <div className="platter-base" />
            <div className="platter">
              <div className="platter-mat" />
              <div className="spindle" />
              <div className="tonearm-base" />
              <div className="tonearm">
                <div className="tonearm-tube" />
                <div className="tonearm-head" />
              </div>
            </div>
            {/* Actieve plaat */}
            {slot >= 0 && (
              <div className="active-record" style={{ '--label': active?.color ?? '#e33' }}>
                <div className="vinyl">
                  <div className="vinyl-grooves" />
                  <div className="vinyl-label">
                    {active?.coverUrl ? <img src={active.coverUrl} alt="" /> : <span>{active?.text ?? ''}</span>}
                  </div>
                </div>
                <div className="vinyl-shine" />
              </div>
            )}
          </div>
          <div className="dome-glass" />
        </div>

        {/* Chromen band met neon-schrift en display */}
        <div className="jb-band">
          <div className="jb-script">Jukebox</div>
          <div className="jb-display">
            <span>{display}</span>
          </div>
        </div>

        {/* Titelkaartjes */}
        <div className={`jb-strips rows-${Math.ceil(Math.max(strips.length, 10) / 5)}`}>
          {strips.map((s) => (
            <div key={s.code} className={`strip ${s.state}`}>
              <b>{s.code}</b>
              <span>{s.text ?? ''}</span>
            </div>
          ))}
        </div>

        {/* Keuzetoetsen */}
        <div className="jb-keys">
          {['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', '5'].map((k) => (
            <div key={k} className={`key ${keys.includes(k) ? 'down' : ''}`}>
              {k}
            </div>
          ))}
        </div>

        {/* Luidsprekerrooster */}
        <div className="jb-grille">
          <div className="grille-fabric" />
          <div className="grille-bars">
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <div className="grille-ring" />
          <div className="grille-medallion" />
        </div>

        <div className="jb-plinth" />
        <div className="jb-neon-base" />
      </div>
    </div>
  )
}

function BubbleTube({ side }) {
  return (
    <div className={`bubble-tube ${side}`}>
      <div className="tube-glow" />
      {Array.from({ length: 7 }, (_, i) => (
        <i key={i} style={{ '--d': `${(i * 0.83) % 4}s`, '--s': `${3 + (i % 3)}px`, '--x': `${(i * 37) % 9}px` }} />
      ))}
      <div className="tube-cap top" />
      <div className="tube-cap bottom" />
    </div>
  )
}
