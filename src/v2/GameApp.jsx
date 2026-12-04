// Volledig spelverloop op de realistische 3D-jukebox. Spelregels: ../game/rules.js.
//
// Drie standen (mode):
//  - 'solo' : één browser speelt organisatie én één team; de andere teams en (optioneel) de
//             organisatie worden gesimuleerd (demo op #/ en de voorbereide quiz op #/spel).
//  - 'host' : de organisatie (computer) is leidend: echte spelstatus, muziek, beoordeling.
//             Teams spelen op hun telefoon via een online sessie (../net/session.js, Supabase).
//  - 'team' : telefoon van één team. Geen eigen spelstatus en geen geluid: toont de gefilterde
//             status van de organisatie en stuurt alleen eigen invoer terug.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import '@fontsource/playfair-display/400.css'
import '@fontsource/playfair-display/700.css'
import '@fontsource/playfair-display/400-italic.css'
import '@fontsource/josefin-sans/400.css'
import '@fontsource/josefin-sans/600.css'
import '@fontsource/yellowtail'
import '@fontsource/special-elite'
import './concept.css'
import './game.css'
import { JukeboxScene, songNo } from './scene/JukeboxScene.js'
import { audio } from '../demo/audio.js'
import { allDone, allJudged, doneTeams, standingsAfter, initialGame, reducer, simulatedPlacement, songsOf, teamsOf, timelineBefore, wrongSlot } from '../game/rules.js'
import { closeSession, createSession, hostSave, useHostSession, useTeamSession } from '../net/session.js'
import { HostVeil, JoinVeil, NetBadge, smallCover } from './SessionPanels.jsx'
import { db, getCover, getFile, loadQuiz, requestPersistence } from '../prep/db.js'
import { quizProblems, songStatus, toGameSongs } from '../prep/quiz.js'
import { correctSlot } from '../demo/data.js'
import { AnswerPanel, Banner, Caption, FinaleOverlay, finaleWinnerAt, LobbyPanel, OrgCue, StandingsPanel, TimelinePanel, TransitionOverlay, VerdictPanel, WaitingPanel } from './panels.jsx'
import OrganizerView from './OrganizerView.jsx'
import DemoMenu from './DemoMenu.jsx'
import { GEMS } from './teams.js'

// Fragmentlengtes van de demonummers (een voorbereide quiz gebruikt de eigen fragmenten)
export const FRAGMENT = { intro: 12, chorus: 45 }

/** Tempo van de plaatwissel vanaf het tweede nummer (1 = oorspronkelijk; 1,35 = 35% sneller). */
const RECORD_SPEED = 1.35

/** Bij de winnaar in de finale speelt het onthullingsfragment van dit nummer (index: 9 = nummer 10). */
const WINNER_SONG = 9

const noop = () => {}

/**
 * @param source 'demo' (demonummers en testmelodieën) of 'quiz' (voorbereide quiz uit de lokale opslag)
 * @param mode   'solo' | 'host' | 'team' (zie boven)
 * @param room   sessiecode (alleen bij mode 'team')
 */
export default function GameApp({ source = 'demo', mode = 'solo', room: teamRoom = null }) {
  const host = mode === 'host'
  const team = mode === 'team'
  const [hg, hostDispatch] = useReducer(reducer, 10, (n) => initialGame(n, host ? { live: true, view: 'organizer' } : {}))
  // ───── Multiplayer ─────
  const net = useTeamSession(team ? teamRoom : null)
  const [room, setRoom] = useState(null) // sessiecode van de organisatie
  const [covers, setCovers] = useState(null) // kleine hoesjes voor de telefoons (pas na onthulling verstuurd)
  const [restore, setRestore] = useState(null) // verwerkte acties bij hervatten
  const session = useHostSession({ room: host ? room : null, g: hg, dispatch: hostDispatch, covers, restore })
  const idle = useMemo(() => initialGame(10, { live: true }), [])
  const g = team ? (net.g ?? idle) : hg
  /** Invoer vanuit de panelen: op de telefoon naar de organisatie, anders direct. */
  const dispatch = team ? net.act : hostDispatch
  /** Spelverloop (regie, automatische stappen): alleen de organisatie (of solo) stuurt dat aan. */
  const ctl = team ? noop : hostDispatch
  const songs = useMemo(() => songsOf(g), [g.songs])
  const [prepared, setPrepared] = useState(source === 'quiz' ? { status: 'loading' } : null)
  const [quizRev, setQuizRev] = useState(0) // na het binnenhalen uit de cloud: quiz opnieuw laden
  const song = songs[g.song]
  const hostRef = useRef(null)
  const sceneRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [startedLocal, setStarted] = useState(false)
  const started = team ? !!net.g : startedLocal
  const [userFile, setUserFile] = useState(null)
  const [draft, setDraftState] = useState(null) // eigen tijdlijnkeuze (nog niet bevestigd)
  const setDraft = (slot) => {
    setDraftState(slot)
    // telefoon: voorlopige keuze ook naar de organisatie (telt als die de tijdlijn sluit)
    if (team && slot != null && g.phase === 'reveal' && g.step === 'place') net.act({ type: 'place', song: g.song, slot, lock: false })
  }
  const music = useRef(null) // welk fragment speelt er nu ("reveal-3-chorus")
  if (import.meta.env.DEV) window.__game = g

  // ───── 3D-scène (opnieuw opbouwen bij 10 ↔ 15 nummers) ─────
  useEffect(() => {
    let jb
    let alive = true
    setReady(false)
    Promise.all(['700 40px "Playfair Display"', 'italic 400 40px "Playfair Display"', '600 40px "Josefin Sans"', '20px "Special Elite"'].map((f) => document.fonts.load(f))).finally(() => {
      if (!alive) return
      try {
        jb = new JukeboxScene(hostRef.current, { songCount: g.songCount, sfx: (n, ...a) => audio.play(n, ...a), getLevel: audio.level })
      } catch (e) {
        // bijv. WebGL niet beschikbaar → melding i.p.v. stil falen
        window.__bootFail?.('3D-jukebox (WebGL/three.js)', e)
        return
      }
      sceneRef.current = jb
      if (import.meta.env.DEV) window.__jb = jb
      jb.power = 0.3
      jb.setDisplay('– –')
      setReady(true)
    })
    return () => {
      alive = false
      jb?.dispose()
      sceneRef.current = null
    }
  }, [g.songCount])

  useEffect(() => () => audio.stopMusic(0.1), [])

  // ───── Organisatie op een telefoon: compact scherm zonder 3D (accu, warmte, betrouwbare audio) ─────
  const compact = useNarrow(host)
  useEffect(() => sceneRef.current?.setRendering(!compact), [compact, ready])

  // ───── Scherm aan houden (organisatie én teams) en geluid na een onderbreking hervatten ─────
  useEffect(() => {
    if (!(host ? startedLocal : team && started)) return
    let lock = null
    let alive = true
    let pending = false
    const keepAwake = async () => {
      if (!alive || document.visibilityState !== 'visible' || lock || pending || !navigator.wakeLock) return
      pending = true
      try {
        const l = await navigator.wakeLock.request('screen')
        if (!alive) return void l.release().catch(() => {})
        lock = l
        l.addEventListener('release', () => (lock = null))
      } catch {
        /* niet ondersteund of geweigerd: scherm volgt de instelling van het toestel */
      } finally {
        pending = false
      }
    }
    // iOS pauzeert het geluid bij bijv. een melding of vergrendelen; de eerstvolgende tik hervat het
    const wake = () => {
      keepAwake() // opnieuw proberen na een tik (sommige browsers willen een gebruikersactie)
      if (host && audio.ctx && audio.ctx.state !== 'running') audio.ctx.resume().catch(() => {})
    }
    const onVisible = () => {
      keepAwake()
      wake()
    }
    keepAwake()
    document.addEventListener('visibilitychange', onVisible)
    document.addEventListener('pointerdown', wake, true)
    return () => {
      alive = false
      lock?.release().catch(() => {})
      document.removeEventListener('visibilitychange', onVisible)
      document.removeEventListener('pointerdown', wake, true)
    }
  }, [host, team, startedLocal, started])

  // ───── Voorbereide quiz laden (instellingen en hoezen; muziek pas per nummer) ─────
  useEffect(() => {
    if (source !== 'quiz') return
    const urls = []
    ;(async () => {
      const quiz = await loadQuiz()
      if (!quiz?.songs?.length) return setPrepared({ status: 'empty' })
      const present = new Set(await db.keys('files'))
      const list = toGameSongs(quiz)
      const small = []
      for (const [i, s] of list.entries()) {
        const c = s.coverId && (await getCover(s.coverId))
        if (c?.blob) {
          urls.push((s.coverUrl = URL.createObjectURL(c.blob)))
          if (host) small[i] = await smallCover(c.blob).catch(() => null)
        }
      }
      hostDispatch({ type: 'reset', songs: list })
      if (host) setCovers(small)
      // opslag permanent houden (ook op de iPhone van de organisatie)
      if (host) requestPersistence()
      const ready = quiz.songs.filter((x) => songStatus(x, present) === 'ready').length
      setPrepared({ status: 'ok', name: quiz.name, problems: quizProblems(quiz, present), count: list.length, ready })
    })().catch((e) => setPrepared({ status: 'error', error: e.message }))
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [source, quizRev])
  // Telefoon: nooit geluid (de muziek speelt alleen op de computer van de organisatie)
  useEffect(() => audio.setEnabled(team ? false : g.sound), [g.sound, team])

  // ───── Muziek: één fragment per nummer en fase; schermwissels onderbreken het niet ─────
  const playMusic = useCallback(
    (kind) => {
      if (team) return
      const key = `${g.phase}-${g.song}-${kind}-${g.songCount}`
      if (music.current === key) return
      music.current = key
      if (song.fileId) audio.playClip(song.fileId, () => getFile(song.fileId), kind === 'intro' ? song.quiz : song.reveal, kind === 'intro' ? 'quiz' : 'reveal').catch((e) => console.warn(e))
      else audio.playSong(song, kind, FRAGMENT[kind])
    },
    [g.phase, g.song, g.songCount, song, team],
  )
  const stopMusic = (fade = 0.6) => {
    music.current = null
    audio.stopMusic(fade)
  }
  /** Organisatie: fragment opnieuw (bewust herstarten). */
  const replayFragment = () => {
    music.current = null
    playMusic(g.phase === 'intro' ? 'intro' : 'chorus')
  }
  /** Bestand van het nummer alvast decoderen terwijl de mechaniek draait. */
  const preload = (sg) => !team && sg?.fileId && audio.loadClip(sg.fileId, () => getFile(sg.fileId)).catch((e) => console.warn(e))

  // ───── Regie van de jukebox per spelmoment ─────
  const token = useRef(0)
  useEffect(() => {
    const s = sceneRef.current
    if (!s || !ready || !started) return
    const my = ++token.current
    const live = () => token.current === my
    const timers = []
    const later = (ms, fn) => timers.push(setTimeout(() => live() && fn(), ms))
    const { phase, step } = g
    const revealedUpTo = phase === 'finale' ? g.songCount : phase === 'reveal' ? g.song + (['select'].includes(step) ? 0 : 1) : 0
    s.setStrips(
      songs.map((x, i) => ({ code: songNo(i, songs.length), done: phase === 'intro' ? i < g.song : i < revealedUpTo, text: i < revealedUpTo ? x.artist : '' })),
      phase === 'intro' || phase === 'reveal' ? g.song : -1,
    )
    const labelFor = (i, shown) => s.setRecordLabel(i, shown ? { artist: songs[i].artist, title: songs[i].title } : {})
    // Zorg dat de plaat van dit nummer op de draaitafel ligt (bij sprongen via het demomenu)
    const ensurePlaced = () => {
      if (s.current !== g.song) s.placeInstant(g.song)
    }
    // Telefoon: stap die (volgens de gedeelde servertijd) al even bezig is, bijv. na herverbinden:
    // direct de eindstand tonen in plaats van de animatie opnieuw af te spelen
    const late = team && (g.stepLag ?? 0) > 2500

    const run = async () => {
      if (phase === 'lobby') {
        stopMusic()
        s.setParty(false)
        s.setOrbit(0)
        s.setPower(0.3, 1.2)
        s.setDisplay('– –')
        s.applyFraming('full', 2.2)
        if (s.current >= 0) await s.returnRecord()
        return
      }
      if (phase === 'opening') {
        s.setParty(false)
        s.setOrbit(0)
        if (step === 'dark') {
          stopMusic()
          s.setPower(0, 0.8)
          s.applyFraming('full', 1.5)
          if (s.current >= 0) s.returnRecord()
          later(1300, () => ctl({ type: 'step', step: 'boot' }))
        }
        if (step === 'boot') {
          audio.play('power')
          ;[0.35, 0.75, 1.2, 1.7].forEach((t) => audio.play('buzz', t))
          s.setDisplay(songNo(0, g.songCount))
          await s.bootUp()
          if (live()) later(400, () => ctl({ type: 'step', step: 'banner' }))
        }
        if (step === 'banner') {
          s.setPower(1, 0.3)
          audio.play('stinger')
          s.applyFraming('dome', 3.2)
          later(3600, () => ctl({ type: 'goto', phase: 'intro', song: 0, step: 'select' }))
        }
        return
      }
      // Plaatwissel vanaf het tweede nummer (fase 1 en 2) sneller: zelfde bewegingen, ±3,5 s korter
      const speed = g.song > 0 ? RECORD_SPEED : 1
      if (phase === 'intro') {
        s.setParty(false)
        s.setOrbit(0)
        s.setPower(1, 0.6)
        s.setDisplay(songNo(g.song, g.songCount))
        if (step === 'select') {
          stopMusic(0.5)
          later(600, () => preload(song))
          if (s.current >= 0) {
            s.applyFraming('dome', 1.8 / speed)
            await s.returnRecord({ speed })
            if (!live()) return
          }
          labelFor(g.song, false)
          if (late) return ensurePlaced()
          await s.loadRecord(g.song, { cinematic: true, speed })
          if (!live()) return
          ctl({ type: 'step', step: 'answer', keepConfirmed: true })
          return
        }
        ensurePlaced()
        labelFor(g.song, false)
        playMusic('intro')
        const answered = host ? allDone(g) : g.answers[g.song][g.myTeam]?.submitted
        s.applyFraming(step === 'done' || answered ? 'dome' : 'deck', 1.8)
        return
      }
      if (phase === 'transition') {
        s.setParty(false)
        if (step === 'build') {
          // Spanning: licht gaat bijna uit, alle titelkaartjes lichten één voor één op,
          // dan barst de jukebox los.
          stopMusic(1.2)
          s.setDisplay('★★')
          s.setPower(0.12, 1.4)
          s.applyFraming('full', 2.5)
          s.setOrbit(0.22, 3)
          if (s.current >= 0) s.returnRecord()
          audio.play('drumroll', 3.2)
          songs.forEach((_, i) =>
            later(900 + i * 230, () => {
              s.setStrips(songs.map((x, k) => ({ code: songNo(k, songs.length), done: k <= i, text: '' })), i)
              audio.play('tick')
            }),
          )
          const end = 900 + songs.length * 230 + 500
          later(end, () => {
            audio.play('cymbal')
            audio.play('stinger', 0.1)
            s.bootUp()
            s.setParty(true, 0.4)
          })
          later(end + 2600, () => s.setParty(false, 2))
          later(end + 1800, () => ctl({ type: 'step', step: 'ready' }))
        } else {
          s.setPower(1, 0.6)
          s.applyFraming('full', 2)
          s.setOrbit(0.22, 2)
        }
        return
      }
      if (phase === 'reveal') {
        s.setOrbit(0, 1.5)
        s.setPower(1, 0.6)
        s.setDisplay(songNo(g.song, g.songCount))
        if (step === 'select') {
          stopMusic(1.0)
          later(1100, () => preload(song))
          s.setParty(false, 1.2)
          labelFor(g.song, false)
          if (s.current >= 0) {
            s.applyFraming('dome', 1.8 / speed)
            await s.returnRecord({ speed })
            if (!live()) return
          }
          if (late) return ensurePlaced()
          audio.play('drumroll', 6.5 / speed, 0.6)
          await s.loadRecord(g.song, { cinematic: true, play: false, speed })
          if (!live()) return
          ctl({ type: 'step', step: 'reveal' })
          return
        }
        if (step === 'reveal') {
          // Onthulling op het middenlabel, daarna feestverlichting en het refrein
          ensurePlaced()
          if (late) {
            labelFor(g.song, true)
            s.setParty(true, 0.8)
            s.applyFraming('deck', 1.2)
            return
          }
          labelFor(g.song, false)
          audio.play('drumroll', 2)
          await s.presentLabel({ artist: song.artist, title: song.title })
          if (!live()) return
          audio.play('cymbal')
          s.setParty(true, 0.8)
          await wait(2300)
          if (!live()) return
          const resumed = s.resumePlay({ frame: 'deck' })
          later(1500, () => playMusic('chorus'))
          await resumed
          if (!live()) return
          later(700, () => ctl({ type: 'step', step: 'verdict' }))
          return
        }
        // verdict / place / result / standings: plaat blijft draaien, muziek speelt door
        if (s.current !== g.song) {
          s.placeInstant(g.song)
          playMusic('chorus')
        }
        labelFor(g.song, true)
        s.setParty(true, 1.2)
        s.applyFraming(step === 'verdict' ? 'deck' : step === 'standings' ? 'full' : 'close', 2)
        return
      }
      if (phase === 'finale') {
        stopMusic(1.2)
        s.setDisplay('★★')
        s.setPower(1, 0.5)
        s.applyFraming('full', 2.5)
        s.setOrbit(0.3, 3)
        s.setParty(false)
        if (s.current >= 0) s.returnRecord()
        later(7900, () => s.setParty(true, 0.5))
        // Bij de winnaar: het onthullingsfragment van nummer 10 (vaste keuze organisatie)
        const w = songs[WINNER_SONG] ?? songs[songs.length - 1]
        if (!team && w) {
          preload(w)
          later(finaleWinnerAt(g), () => {
            music.current = 'finale-winner'
            if (w.fileId) audio.playClip(w.fileId, () => getFile(w.fileId), w.reveal, 'reveal').catch((e) => console.warn(e))
            else audio.playSong(w, 'reveal', FRAGMENT.reveal)
          })
        }
      }
    }
    run()
    return () => timers.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, started, g.phase, g.step, g.song, g.nonce])

  // Camera uitzoomen zodra het eigen antwoord binnen is
  const mySubmitted = !host && g.answers[g.song]?.[g.myTeam]?.submitted
  useEffect(() => {
    if (!host && g.phase === 'intro' && g.step === 'answer' && mySubmitted) sceneRef.current?.applyFraming('dome', 2)
  }, [mySubmitted, g.phase, g.step])

  // Startpositie van de eigen tijdlijnkeuze: los boven de tijdlijn
  useEffect(() => setDraftState(null), [g.song, g.phase, g.nonce])

  // ───── Volgende stap (wat de organisatie zou doen) ─────
  const advance = useAdvance(g, ctl, draft)
  if (import.meta.env.DEV) Object.assign(window, { __dispatch: dispatch, __advance: advance, __audio: audio, __net: team ? net : session })

  // ───── Simulatie: andere teams, automatische stappen en (optioneel) de organisatie ─────
  const stepKey = `${g.phase}|${g.step}|${g.song}|${g.nonce}`
  const t0 = useRef({ key: null, t: 0 })
  if (t0.current.key !== stepKey) t0.current = { key: stepKey, t: performance.now() }
  useEffect(() => {
    if (!started || team) return
    const dispatch = ctl
    const timers = []
    const at = (ms, fn) => timers.push(setTimeout(fn, Math.max(0, ms - (performance.now() - t0.current.t))))
    const after = (ms, fn) => timers.push(setTimeout(fn, ms))
    const T = teamsOf(g)
    // live: alleen echte teams, niets simuleren
    const others = g.live ? [] : T.map((t) => t.id).filter((t) => t !== g.myTeam)
    const auto = g.autoplay
    const { phase, step } = g

    if (phase === 'lobby' && !g.live) {
      for (let i = g.joined; i < T.length; i++)
        at(800 + i * 900, () => {
          dispatch({ type: 'join', n: i + 1 })
          audio.play('tick')
        })
      if (auto && g.joined === T.length) at(6000, advance)
    }
    if (phase === 'intro' && step === 'answer') {
      others.forEach((t) => {
        if (!g.answers[g.song][t].submitted) at(2500 + g.sample[g.song][t].at * 1500, () => dispatch({ type: 'submit', song: g.song, team: t }))
      })
      if (allDone(g)) after(900, () => dispatch({ type: 'step', step: 'done', keepConfirmed: true }))
    }
    if (auto && phase === 'intro' && step === 'done') at(3000, advance)
    if (auto && phase === 'transition' && step === 'ready')
      at(4000, () => {
        // gesimuleerde organisatie bevestigt de suggesties en start fase 2
        for (let i = 0; i < g.songCount; i++) dispatch({ type: 'judgeAll', song: i })
        setTimeout(advance, 50)
      })
    if (phase === 'reveal') {
      if (step === 'verdict') at(5500, () => dispatch({ type: 'step', step: g.song === 0 ? 'result' : 'place' }))
      if (step === 'place') {
        others.forEach((t, i) => {
          if (!g.place[g.song][t]?.locked)
            at(2500 + i * 1500 + (g.song % 3) * 500, () => dispatch({ type: 'place', song: g.song, team: t, slot: simulatedPlacement(g, g.song, t), lock: true }))
        })
        if (allDone(g)) after(900, () => dispatch({ type: 'step', step: 'result' }))
      }
      if (step === 'result' && standingsAfter(g, g.song)) at(6500, () => dispatch({ type: 'step', step: 'standings' }))
      if (auto && step === 'result' && !standingsAfter(g, g.song)) at(6500, advance)
      if (auto && step === 'standings') at(6000, advance)
    }
    return () => timers.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, g.phase, g.step, g.song, g.nonce, doneTeams(g).join(), g.joined, g.autoplay, g.myTeam, g.live, g.teams])

  // ───── Demo: simuleer een goed of fout antwoord / plaatsing voor het eigen team ─────
  const simulate = (good) => {
    const me = g.myTeam
    if (g.phase === 'intro' && g.step !== 'done' && !g.answers[g.song][me].submitted) {
      const v = good ? { artist: song.artist, title: song.title } : { artist: 'Blondie', title: 'Call me' }
      dispatch({ type: 'submit', song: g.song, team: me, values: v })
    } else if (g.phase === 'reveal' && g.step === 'place' && g.song > 0) {
      const tl = timelineBefore(g, g.song)
      const slot = good ? correctSlot(tl, song) : wrongSlot(g, g.song) ?? correctSlot(tl, song)
      setDraft(slot)
      dispatch({ type: 'place', song: g.song, team: me, slot, lock: true })
    } else if (g.phase === 'reveal' || g.phase === 'transition' || g.phase === 'finale') {
      // Oordeel van de organisatie over het eigen antwoord van het huidige nummer
      ;['artist', 'title'].forEach((f) => dispatch({ type: 'judge', song: g.song, team: me, field: f, value: good }))
    }
  }

  const start = async () => {
    await audio.unlock()
    audio.play('coin')
    setStarted(true)
  }

  const shareUrl = useShareUrl(host ? room : null)
  const ctx = { g, dispatch, songs, song, advance, draft, setDraft, userFile, playMusic, replayFragment, source, mode, session: host ? { room, url: shareUrl, ...session } : null }
  const { phase, step } = g
  const organizer = host || (!team && g.view === 'organizer')
  const solo = mode === 'solo'

  /** Organisatie: nieuwe sessie (of teams aangepast in de wachtkamer). */
  // Aantal teams wijzigen in de wachtkamer: al door teams gekozen namen blijven staan
  const configureTeams = (teams) => hg.phase === 'lobby' && hostDispatch({ type: 'reset', teams: teams.map((t, i) => hg.teams[i] ?? t) })
  const newSession = async (teams, code) => {
    const old = room
    const final = await createSession(code, teams) // fout → melding in HostVeil
    if (old && old !== final) closeSession(old)
    hostSave.clear()
    setRestore(null)
    hostDispatch({ type: 'reset', teams })
    setRoom(final)
  }
  const resume = (saved) => {
    setRestore(saved.net ?? null)
    hostDispatch({ type: 'set', patch: { ...saved.g, songs: hg.songs, live: true, view: 'organizer', notice: null, online: [] } })
    setRoom(saved.room)
  }
  // Organisatie: lopende sessie bewaren, zodat vernieuwen van de pagina niets kost
  useEffect(() => {
    if (!host || !room) return
    const t = setTimeout(() => {
      const { songs: _s, sample: _x, ...rest } = hg
      hostSave.save({ room, source, songCount: hg.songCount, g: rest, net: session.snapshot(), at: Date.now() })
    }, 400)
    return () => clearTimeout(t)
  }, [host, room, source, hg, session.snapshot])

  return (
    <div className={`concept game phase-${phase} step-${step} ${organizer ? 'is-org' : ''} ${compact ? 'compact-org' : ''}`}>
      <div ref={hostRef} className="stage3d" />
      <div className="vignette" />

      {started && !organizer && <Header g={g} />}
      {team && started && <NetBadge net={net} />}

      {started && !organizer && (
        <AnimatePresence mode="wait">
          {phase === 'lobby' && <LobbyPanel key="lobby" {...ctx} />}
          {phase === 'opening' && step === 'banner' && <Banner key="ban" eyebrow="Fase 1" title="Introquiz" sub={`${g.songCount} nummers · artiest & titel`} />}
          {phase === 'intro' && step === 'select' && <Caption key={`sel${g.song}`} eyebrow={`Fase 1 · Nummer ${g.song + 1}`} text="" />}
          {phase === 'intro' && step !== 'select' && !g.answers[g.song][g.myTeam].submitted && <AnswerPanel key={`ans${g.song}`} {...ctx} />}
          {phase === 'intro' && step !== 'select' && g.answers[g.song][g.myTeam].submitted && <WaitingPanel key={`wait${g.song}`} {...ctx} />}
          {phase === 'transition' && <TransitionOverlay key="tr" {...ctx} />}
          {phase === 'reveal' && step === 'select' && <Caption key={`rsel${g.song}`} eyebrow={`Fase 2 · Nummer ${g.song + 1}`} text="" />}
          {phase === 'reveal' && step === 'reveal' && <Caption key={`rrev${g.song}`} eyebrow={`Fase 2 · Onthulling ${songNo(g.song, g.songCount)}`} text="" />}
          {phase === 'reveal' && step === 'verdict' && <VerdictPanel key={`ver${g.song}`} {...ctx} />}
          {phase === 'reveal' && (step === 'place' || step === 'result') && <TimelinePanel key={`tl${g.song}-${g.nonce}`} {...ctx} />}
          {phase === 'reveal' && step === 'standings' && <StandingsPanel key={`st${g.song}`} {...ctx} />}
          {phase === 'finale' && <FinaleOverlay key={`fin${g.nonce}`} {...ctx} />}
        </AnimatePresence>
      )}

      {started && organizer && <OrganizerView {...ctx} />}
      {started && solo && !organizer && <OrgCue {...ctx} />}

      {started && solo && <DemoMenu {...ctx} simulate={simulate} setUserFile={setUserFile} />}

      {!started && solo && source === 'demo' && <StartVeil ready={ready} onStart={start} userFile={userFile} setUserFile={setUserFile} />}
      {!started && solo && source === 'quiz' && <QuizVeil ready={ready} prepared={prepared} onStart={start} />}
      {!started && host && (
        <HostVeil
          ready={ready}
          source={source}
          prepared={prepared}
          g={hg}
          room={room}
          url={shareUrl}
          session={session}
          onConfigure={configureTeams}
          onCreate={newSession}
          onResume={resume}
          onStart={start}
          onQuizChanged={() => setQuizRev((r) => r + 1)}
        />
      )}
      {!started && team && <JoinVeil room={teamRoom} net={net} ready={ready} />}
    </div>
  )
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

function Header({ g }) {
  const team = teamsOf(g)[g.myTeam]
  const inGame = g.phase === 'intro' || g.phase === 'reveal'
  return (
    <header className="c-top">
      <div className="c-team">
        <i className="gem" style={{ '--gem': GEMS[g.myTeam] }} />
        <span>{team.name}</span>
      </div>
      <div className="c-round">
        {inGame ? (
          <>
            <em>{g.phase === 'intro' ? 'Fase 1' : 'Fase 2'}</em> {g.song + 1} <small>/ {g.songCount}</small>
          </>
        ) : (
          <em>{g.phase === 'finale' ? 'Finale' : g.phase === 'transition' ? 'Pauze' : 'Avondeditie'}</em>
        )}
      </div>
    </header>
  )
}


/** De knop 'volgende' van de organisatie: wat er gebeurt hangt af van het spelmoment. */
function useAdvance(g, dispatch, draft) {
  const ref = useRef()
  ref.current = () => {
    const { phase, step, song } = g
    const last = g.songCount - 1
    if (phase === 'lobby') return dispatch({ type: 'goto', phase: 'opening', step: 'dark' })
    if (phase === 'opening') return dispatch({ type: 'goto', phase: 'intro', song: 0, step: 'select' })
    if (phase === 'intro') {
      if (step === 'select') return dispatch({ type: 'step', step: 'answer', keepConfirmed: true })
      if (step === 'answer') {
        // Organisatie sluit het nummer: wie nog niet bevestigde, levert in wat er staat
        teamsOf(g).forEach((t) => !g.answers[song][t.id].submitted && dispatch({ type: 'submit', song, team: t.id, values: t.id === g.myTeam || g.live ? {} : undefined }))
        return dispatch({ type: 'step', step: 'done', keepConfirmed: true })
      }
      if (song < last) return dispatch({ type: 'goto', phase: 'intro', song: song + 1, step: 'select' })
      return dispatch({ type: 'goto', phase: 'transition', step: 'build' })
    }
    if (phase === 'transition') {
      if (step === 'build') return dispatch({ type: 'step', step: 'ready' })
      // Fase 2 pas als alles beoordeeld is: anders naar het beoordelingsscherm
      if (!allJudged(g)) return dispatch({ type: 'set', patch: { view: 'organizer', notice: { kind: 'judge', at: Date.now() } } })
      return dispatch({ type: 'goto', phase: 'reveal', song: 0, step: 'select' })
    }
    if (phase === 'reveal') {
      if (step === 'select') return dispatch({ type: 'step', step: 'reveal' })
      if (step === 'reveal') return dispatch({ type: 'step', step: 'verdict' })
      if (step === 'verdict') return dispatch({ type: 'step', step: song === 0 ? 'result' : 'place' })
      if (step === 'place') {
        // Organisatie sluit de tijdlijn: niet bevestigde keuzes worden vergrendeld (geen keuze = 0 punten)
        teamsOf(g).forEach((t) => {
          if (g.place[song][t.id]?.locked) return
          // live: de voorlopige keuze van het team (of geen keuze = 0 punten)
          const slot = g.live ? (g.place[song][t.id]?.slot ?? null) : t.id === g.myTeam ? draft : simulatedPlacement(g, song, t.id)
          dispatch({ type: 'place', song, team: t.id, slot, lock: true })
        })
        return dispatch({ type: 'step', step: 'result' })
      }
      if (step === 'result' && standingsAfter(g, song)) return dispatch({ type: 'step', step: 'standings' })
      if (song < last) return dispatch({ type: 'goto', phase: 'reveal', song: song + 1, step: 'select' })
      return dispatch({ type: 'goto', phase: 'finale' })
    }
    if (phase === 'finale') return g.live ? undefined : dispatch({ type: 'reset' })
  }
  return useCallback(() => ref.current(), [])
}

function QuizVeil({ ready, prepared, onStart }) {
  const st = prepared?.status
  const problems = prepared?.problems ?? []
  return (
    <div className="c-veil">
      <div className="c-veil-inner">
        <div className="c-script">Jukebox</div>
        <div className="c-sub">{st === 'ok' ? prepared.name + ' · ' + prepared.count + ' nummers' : 'Voorbereide quiz'}</div>
        {st === 'loading' && <p className="p-note">Quiz laden…</p>}
        {st === 'empty' && <p className="p-note">Er is nog geen voorbereide quiz in deze browser.</p>}
        {st === 'error' && <p className="p-note">Kan de quiz niet laden: {prepared.error}</p>}
        {st === 'ok' && problems.length > 0 && (
          <div className="veil-problems">
            <b>De quiz is nog niet speelklaar:</b>
            <ul>
              {problems.slice(0, 6).map((p) => (
                <li key={p}>{p}</li>
              ))}
              {problems.length > 6 && <li>… en nog {problems.length - 6}</li>}
            </ul>
          </div>
        )}
        <button className="brass" onClick={onStart} disabled={!ready || st !== 'ok' || problems.length > 0}>
          <i className="jewel" />
          {ready ? 'Start de quiz' : 'Jukebox opwarmen…'}
        </button>
        <a className="c-link" href="#/voorbereiding">
          Naar de voorbereiding
        </a>
      </div>
    </div>
  )
}

function StartVeil({ ready, onStart, userFile, setUserFile }) {
  const [loading, setLoading] = useState(false)
  return (
    <div className="c-veil">
      <div className="c-veil-inner">
        <div className="c-script">Jukebox</div>
        <div className="c-sub">Muziekquiz · avondeditie</div>
        <button className="brass" onClick={onStart} disabled={!ready}>
          <i className="jewel" />
          {ready ? 'Start de show' : 'Jukebox opwarmen…'}
        </button>
        <label className="c-file">
          <input
            type="file"
            accept=".m4a,.mp3,.wav,audio/*"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setLoading(true)
              try {
                setUserFile(await audio.loadUserFile(f))
              } finally {
                setLoading(false)
              }
            }}
          />
          {loading ? 'Bezig met laden…' : userFile ? `♪ ${userFile.name}${userFile.meta?.coverUrl ? ' · hoes gevonden' : ''}` : '♪ Optioneel: eigen muziekbestand (nummer 1)'}
        </label>
        <a className="c-link" href="#/v1">
          Vorige versie
        </a>
      </div>
    </div>
  )
}

/** Uitnodigingslink voor de telefoons: dit online adres + de sessiecode. Bewust zonder #: WhatsApp
 *  en andere apps laten het deel na een # soms weg, en dan zou de telefoon in de demo belanden. */
function useShareUrl(room) {
  if (!room) return null
  return { href: `${location.origin}${location.pathname}?team=${room}` }
}

/** Smal scherm (telefoon) voor de organisatie? */
function useNarrow(active) {
  const query = '(max-width: 760px)'
  const [narrow, setNarrow] = useState(() => active && window.matchMedia(query).matches)
  useEffect(() => {
    if (!active) return setNarrow(false)
    const mq = window.matchMedia(query)
    const on = () => setNarrow(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [active])
  return narrow
}
