import { useEffect, useRef, useState } from 'react'
import { audio } from './audio.js'
import { JB_H, JB_W, slotCode } from './Jukebox.jsx'

export function useViewport() {
  const get = () => ({ w: window.innerWidth, h: window.visualViewport?.height ?? window.innerHeight })
  const [vp, setVp] = useState(get)
  useEffect(() => {
    const on = () => setVp(get())
    window.addEventListener('resize', on)
    window.visualViewport?.addEventListener('resize', on)
    return () => {
      window.removeEventListener('resize', on)
      window.visualViewport?.removeEventListener('resize', on)
    }
  }, [])
  return vp
}

/** Schaal van de jukebox per weergavemodus. */
export function jukeboxScale(mode, vp) {
  const w = Math.min(vp.w, 480) - 28
  const byW = w / JB_W
  const frac = { full: 0.8, medium: 0.5, compact: 0.36, mini: 0.25 }[mode] ?? 0.8
  return Math.max(0.2, Math.min(byW, (vp.h * frac) / JB_H, 1.15))
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Mechanische plaatwissel: oude plaat terug, toetsen indrukken, grijper, optillen,
 * neerleggen, naald erin. Start opnieuw bij elke nieuwe `runKey`.
 */
export function useRecordSequence(runKey, slot, { onPlay, fast = false, drumroll = false } = {}) {
  const [stage, setStage] = useState(runKey ? 'rack' : 'rack')
  const [curSlot, setCurSlot] = useState(-1)
  const [keys, setKeys] = useState([])
  const onPlayRef = useRef(onPlay)
  onPlayRef.current = onPlay
  const lastSlot = useRef(-1)

  useEffect(() => {
    if (runKey == null || slot < 0) return
    let cancelled = false
    const k = (ms) => wait(fast ? ms * 0.7 : ms).then(() => cancelled && Promise.reject('cancel'))
    ;(async () => {
      // Vorige plaat terugleggen
      if (lastSlot.current >= 0) {
        audio.stopMusic(0.4)
        setStage('stop')
        audio.play('click', 0, 0.7)
        await k(500)
        setStage('rack')
        audio.play('motor', 0.9)
        await k(1100)
      }
      setStage('rack')
      setCurSlot(slot)
      setKeys([])
      await k(250)
      lastSlot.current = slot
      const code = slotCode(slot)
      setKeys([code[0]])
      audio.play('key')
      await k(380)
      setKeys([code[0], code[1]])
      audio.play('key')
      await k(250)
      setStage('select')
      audio.play('motor', 0.9)
      if (drumroll) audio.play('drumroll', 3.4)
      await k(1150)
      setKeys([])
      setStage('lift')
      audio.play('whoosh', 0, 0.9)
      await k(1250)
      setStage('place')
      audio.play('click', 0.25, 0.5)
      audio.play('click', 0.3, 0.3)
      await k(950)
      setStage('needle')
      audio.play('motor', 0.8)
      await k(950)
      setStage('play')
      audio.play('needle', 0.25)
      await k(350)
      onPlayRef.current?.()
    })().catch(() => {})
    return () => {
      cancelled = true
    }
  }, [runKey, slot, fast, drumroll])

  return { stage, slot: curSlot, keys }
}

/** Herhaal een callback na `ms`, alleen zolang `active`. */
export function useTimeout(fn, ms, deps) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    if (ms == null) return
    const id = setTimeout(() => ref.current(), ms)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
