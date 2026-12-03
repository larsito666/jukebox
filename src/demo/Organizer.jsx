// Regiekamer voor de organisatie: bediening en beoordeling van de antwoorden.
import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { TEAMS, similarity } from './data.js'
import { answerOf, scores } from './state.js'
import { slotCode } from './Jukebox.jsx'
import { audio } from './audio.js'

const STEP_LABEL = {
  idle: 'Klaar',
  dark: 'Opening',
  boot: 'Opening',
  banner: 'Opening',
  select: 'Plaat wordt gekozen',
  play: 'Fragment speelt · teams antwoorden',
  done: 'Alle antwoorden binnen',
  interlude: 'Start ronde 2',
  reveal: 'Onthulling',
  verdict: 'Teams zien hun antwoord',
  place: 'Teams plaatsen op tijdlijn',
  result: 'Uitslag tijdlijn',
  standings: 'Tussenstand',
  drum: 'Finale',
}

export default function Organizer({ state, dispatch, songs, song, advance, jukebox }) {
  const maxTab = state.phase === 'intro' ? state.song : state.phase === 'lobby' || state.phase === 'opening' ? -1 : songs.length - 1
  const [tab, setTab] = useState(Math.max(0, state.song))
  useEffect(() => {
    if (state.phase === 'intro') setTab(state.song)
  }, [state.phase, state.song])

  const sc = scores(state)
  const inGame = state.phase === 'intro' || state.phase === 'reveal'

  return (
    <main className="organizer">
      <section className="org-top">
        <div className="org-jb">{jukebox}</div>
        <div className="org-now">
          <div className="org-step">{STEP_LABEL[state.step] ?? state.step}</div>
          {inGame ? (
            <>
              <div className="org-code">
                {slotCode(state.song)} <small>· {state.phase === 'intro' ? 'intro' : 'onthulling'}</small>
              </div>
              <div className="org-artist">{song.artist}</div>
              <div className="org-title">{song.title}</div>
              <div className="org-year">{song.year}</div>
            </>
          ) : (
            <div className="org-title">{state.phase === 'lobby' ? `${state.joined}/4 teams binnen` : state.phase}</div>
          )}
          <div className="org-buttons">
            {inGame && (
              <button className="metal" onClick={() => audio.playSong(song, state.phase === 'reveal' ? 'chorus' : 'intro', state.phase === 'reveal' ? 14 : 9)}>
                ↻ Fragment
              </button>
            )}
            <button className="metal go" onClick={advance}>
              {state.phase === 'lobby' ? 'Start de show' : 'Volgende ▸'}
            </button>
          </div>
        </div>
      </section>

      <section className="org-lamps">
        {TEAMS.map((t) => (
          <div key={t.id} className={`org-lamp ${state.confirmed.includes(t.id) || (state.phase === 'lobby' && t.id < state.joined) ? 'on' : ''}`} style={{ '--team': t.color }}>
            <i />
            <span>{t.name}</span>
            {state.phase === 'reveal' && <b>{sc[t.id].total}</b>}
          </div>
        ))}
      </section>

      {maxTab >= 0 && (
        <section className="judge">
          <div className="judge-head">
            <span>Beoordeling</span>
            <button className="metal small" onClick={() => dispatch({ type: 'judgeAll', song: tab })}>
              Suggesties overnemen
            </button>
          </div>
          <div className="judge-tabs">
            {songs.slice(0, maxTab + 1).map((s, i) => {
              const open = TEAMS.some((t) => state.judge[i][t.id].artist === null || state.judge[i][t.id].title === null)
              return (
                <button key={i} className={`jt ${i === tab ? 'sel' : ''} ${open ? 'open' : 'done'}`} onClick={() => setTab(i)}>
                  {slotCode(i)}
                </button>
              )
            })}
          </div>
          <JudgeTable state={state} dispatch={dispatch} songs={songs} s={Math.min(tab, maxTab)} />
          <p className="judge-note">Teams zien hun beoordeling pas in ronde 2.</p>
        </section>
      )}
    </main>
  )
}

function JudgeTable({ state, dispatch, songs, s }) {
  const correct = songs[s]
  return (
    <div className="jtable">
      <div className="jt-correct">
        <span>{correct.artist}</span> · <span>{correct.title}</span>
      </div>
      {TEAMS.map((t) => {
        const ans = answerOf(state, s, t.id)
        const pending = state.phase === 'intro' && s === state.song && !state.confirmed.includes(t.id)
        return (
          <motion.div key={t.id} className="jrow" style={{ '--team': t.color }} layout>
            <div className="jr-team">
              <i>{t.emblem}</i>
              {t.name}
            </div>
            {['artist', 'title'].map((f) => {
              const v = state.judge[s][t.id][f]
              const sim = similarity(ans[f], correct[f])
              return (
                <div key={f} className="jcell">
                  <span className={`ja ${pending ? 'pending' : ''}`}>{pending ? '…' : ans[f] || '—'}</span>
                  <span className={`hint ${sim >= 0.75 ? 'good' : sim > 0.4 ? 'maybe' : ''}`}>{pending ? '' : `${Math.round(sim * 100)}%`}</span>
                  <span className="rocker">
                    <button
                      className={v === true ? 'on ok' : ''}
                      onClick={() => {
                        audio.play('click')
                        dispatch({ type: 'judge', song: s, team: t.id, field: f, value: v === true ? null : true })
                      }}
                      aria-label="Goed"
                    >
                      ✓
                    </button>
                    <button
                      className={v === false ? 'on bad' : ''}
                      onClick={() => {
                        audio.play('click', 0, 0.8)
                        dispatch({ type: 'judge', song: s, team: t.id, field: f, value: v === false ? null : false })
                      }}
                      aria-label="Fout"
                    >
                      ✕
                    </button>
                  </span>
                </div>
              )
            })}
          </motion.div>
        )
      })}
    </div>
  )
}
