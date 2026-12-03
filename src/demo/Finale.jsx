// Finale: tromgeroffel, plaatsen 4 → 2, daarna de winnaar met gouden plaat en confetti.
import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { TEAMS } from './data.js'
import { scores } from './state.js'
import { audio } from './audio.js'
import { Counter } from './screens.jsx'

export default function Finale({ state, songs, jukebox }) {
  const [phase, setPhase] = useState('drum')
  const sc = scores(state)
  const max = songs.length * 3
  const ranking = TEAMS.map((t) => ({ ...t, total: sc[t.id].total })).sort((a, b) => b.total - a.total || a.id - b.id)
  // Gelijke stand: gedeelde winst (beslisregel volgt in de spelregels)
  const winners = ranking.filter((t) => t.total === ranking[0].total)
  const winner = winners[0]
  const rest = ranking.slice(winners.length)
  const [shownRanks, setShownRanks] = useState(0)

  useEffect(() => {
    setPhase('drum')
    setShownRanks(0)
    const timers = []
    const at = (ms, fn) => timers.push(setTimeout(fn, ms))
    audio.play('drumroll', 3)
    at(3100, () => setPhase('ranks'))
    ;[3200, 4300, 5400].slice(0, Math.max(0, TEAMS.length - 1)).forEach((ms, i) =>
      at(ms, () => {
        setShownRanks(i + 1)
        audio.play('cymbal')
      }),
    )
    at(6200, () => audio.play('drumroll', 1.6))
    at(7900, () => {
      setPhase('winner')
      audio.play('fanfare')
    })
    return () => timers.forEach(clearTimeout)
  }, [state.nonce])

  const confetti = useMemo(
    () =>
      Array.from({ length: 90 }, (_, i) => ({
        x: Math.random() * 100,
        d: Math.random() * 2.5,
        t: 2.8 + Math.random() * 2.5,
        r: Math.random() * 360,
        c: ['#ffc24a', '#ff3d9a', '#2ee6d6', '#ff5a3c', '#fff'][i % 5],
        w: 6 + Math.random() * 6,
      })),
    [],
  )

  return (
    <main className={`finale f-${phase}`}>
      <div className="spotlights">
        <i />
        <i />
        <i />
      </div>
      <div className="finale-jb">{jukebox}</div>

      <AnimatePresence>
        {phase === 'drum' && (
          <motion.div className="finale-tease" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            En de winnaar is
            <span className="dots">
              <i />
              <i />
              <i />
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="podium">
        {rest
          .slice()
          .reverse()
          .map((t, i) => {
            const place = ranking.length - i
            return (
              <AnimatePresence key={t.id}>
                {shownRanks > i && (
                  <motion.div
                    className="podium-plaque"
                    style={{ '--team': t.color }}
                    initial={{ y: 80, opacity: 0, scale: 0.6 }}
                    animate={{ y: 0, opacity: 1, scale: phase === 'winner' ? 0.85 : 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 18 }}
                  >
                    <span className="pp-place">{place}</span>
                    <span className="pp-emblem">{t.emblem}</span>
                    <span className="pp-name">{t.name}</span>
                    <span className="pp-score">{t.total}</span>
                  </motion.div>
                )}
              </AnimatePresence>
            )
          })}
      </div>

      <AnimatePresence>
        {phase === 'winner' && (
          <motion.div className="winner" style={{ '--team': winner.color }} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            <div className="winner-rays" />
            <motion.div
              className="gold-record"
              initial={{ y: 200, scale: 0.2, rotate: -180 }}
              animate={{ y: 0, scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 90, damping: 12 }}
            >
              <div className="gr-disc">
                <div className="gr-label">
                  <span>{winner.emblem}</span>
                </div>
              </div>
            </motion.div>
            <motion.div className="winner-sign" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.6, type: 'spring', stiffness: 200, damping: 12 }}>
              {winners.length > 1 ? 'Winnaars' : 'Winnaar'}
            </motion.div>
            <motion.div className="winner-name" initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 1.1 }}>
              {winners.map((w) => w.name).join(' & ')}
              <small>{winners.length > 1 ? 'Gedeelde eerste plaats' : winner.members.join(' & ')}</small>
            </motion.div>
            <motion.div className="winner-score" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.5 }}>
              <Counter value={winner.total} duration={1400} /> <small>/ {max}</small>
            </motion.div>
            <div className="confetti">
              {confetti.map((c, i) => (
                <i
                  key={i}
                  style={{ left: `${c.x}%`, background: c.c, width: c.w, height: c.w * 0.45, animationDelay: `${c.d}s`, animationDuration: `${c.t}s`, '--r': `${c.r}deg` }}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  )
}
