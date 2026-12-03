// Persoonlijke chronologische tijdlijn. Compacte rijen, de nieuwe plaat is te slepen
// of met ▲/▼ te verplaatsen; geschikt voor 10–15 platen op een telefoon.
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, Reorder } from 'motion/react'
import { TEAMS, correctSlot } from './data.js'
import { placementOf, timelineBefore } from './state.js'
import { audio } from './audio.js'

export default function Timeline({ state, dispatch, song, draftSlot, setDraftSlot }) {
  const s = state.song
  const my = state.myTeam
  const tl = timelineBefore(state, s)
  const result = state.step === 'result'
  const confirmed = state.confirmed.includes(my)
  const placed = state.place[s][my]
  const locked = confirmed || result
  const first = s === 0
  const pl = placementOf(state, s, my)

  // Na de uitslag schuift de plaat naar de juiste positie
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    setSettled(false)
    if (!result) return
    audio.play(pl?.ok ? 'correct' : 'wrong', 0.5)
    const id = setTimeout(() => {
      setSettled(true)
      if (!pl?.ok) audio.play('motor', 0.6)
    }, 1900)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, s])

  const mySlot = placed?.slot ?? draftSlot
  const slot = first ? 0 : result && settled ? correctSlot(tl, song) : Math.min(mySlot, tl.length)
  const ids = tl.map((x) => x.id)
  const order = [...ids.slice(0, slot), 'new', ...ids.slice(slot)]

  const move = (to) => {
    if (locked) return
    const n = Math.max(0, Math.min(tl.length, to))
    if (n !== draftSlot) audio.play('tick')
    setDraftSlot(n)
  }

  // Nieuwe plaat in beeld houden
  const newRef = useRef(null)
  useEffect(() => {
    newRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [slot])

  const confirm = () => {
    audio.play('coin')
    dispatch({ type: 'place', song: s, team: my, slot: mySlot })
    dispatch({ type: 'confirm', team: my })
  }

  return (
    <div className={`timeline ${result ? 'is-result' : ''}`}>
      <motion.div className="tl-scroll" layoutScroll>
        <div className="tl-end top">ouder</div>
        <Reorder.Group
          as="ol"
          axis="y"
          values={order}
          onReorder={(o) => move(o.indexOf('new'))}
          className="tl-list"
        >
          {order.map((id) => {
            if (id === 'new') {
              return (
                <Reorder.Item
                  key="new"
                  value="new"
                  ref={newRef}
                  dragListener={!locked && !first}
                  className={`tl-row new ${result ? (pl?.ok ? 'ok' : 'bad') : ''}`}
                  style={{ '--label': song.color }}
                  whileDrag={{ scale: 1.04, boxShadow: '0 12px 30px rgba(0,0,0,.6)' }}
                >
                  <Year year={song.year} hidden={!result} />
                  <span className="tl-disc spin" />
                  <span className="tl-text">
                    <b>{song.artist}</b>
                    <small>{song.title}</small>
                  </span>
                  {!locked && !first && (
                    <span className="tl-arrows">
                      <button type="button" onClick={() => move(slot - 1)} disabled={slot === 0} aria-label="Eerder">
                        ▲
                      </button>
                      <button type="button" onClick={() => move(slot + 1)} disabled={slot === tl.length} aria-label="Later">
                        ▼
                      </button>
                    </span>
                  )}
                  <AnimatePresence>
                    {result && (
                      <motion.span
                        className="tl-stamp"
                        initial={{ scale: 3, opacity: 0, rotate: -20 }}
                        animate={{ scale: 1, opacity: 1, rotate: -6 }}
                        transition={{ delay: 0.45, type: 'spring', stiffness: 380, damping: 13 }}
                      >
                        {pl?.ok ? '+1' : '✕'}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </Reorder.Item>
              )
            }
            const x = tl.find((t) => t.id === id)
            return (
              <Reorder.Item key={id} value={id} dragListener={false} className="tl-row" style={{ '--label': x.color }}>
                <Year year={x.year} />
                <span className="tl-disc" />
                <span className="tl-text">
                  <b>{x.artist}</b>
                  <small>{x.title}</small>
                </span>
              </Reorder.Item>
            )
          })}
        </Reorder.Group>
        <div className="tl-end bottom">nieuwer</div>
      </motion.div>

      <div className="tl-footer">
        {first ? (
          <div className="tl-note">Eerste plaat · altijd goed</div>
        ) : result ? (
          <div className={`tl-note ${pl?.ok ? 'ok' : 'bad'}`}>{pl?.ok ? 'Precies goed geplaatst!' : 'Net mis — de plaat schuift naar zijn plek'}</div>
        ) : confirmed ? (
          <MiniLamps state={state} />
        ) : (
          <button className="arcade wide" onClick={confirm}>
            <span className="arcade-cap" />
            <span className="arcade-label">Plaats plaat</span>
          </button>
        )}
      </div>
    </div>
  )
}

function Year({ year, hidden }) {
  return (
    <span className="tl-year">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={hidden ? 'h' : 'v'}
          initial={{ rotateX: 90, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          exit={{ rotateX: -90, opacity: 0 }}
          transition={{ duration: 0.35 }}
        >
          {hidden ? '????' : year}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

function MiniLamps({ state }) {
  return (
    <div className="mini-lamps">
      {TEAMS.map((t) => (
        <i key={t.id} className={state.confirmed.includes(t.id) ? 'on' : ''} style={{ '--team': t.color }}>
          {t.emblem}
        </i>
      ))}
      <span>Wachten op de andere teams</span>
    </div>
  )
}
