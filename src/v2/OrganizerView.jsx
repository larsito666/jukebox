// Organisatiescherm: regie van de avond en beoordeling van de antwoorden. De organisatie
// heeft altijd het laatste woord; de automatische suggestie is alleen een hulpmiddel.
import { useEffect, useState } from 'react'
import { code } from './scene/JukeboxScene.js'
import { audio } from '../demo/audio.js'
import { similarity } from '../demo/data.js'
import { HALF, doneTeams, gainSince, maxScore, ranking, standingsAfter, fmtPoints, openJudgements, scores, teamsOf, verdictOf } from '../game/rules.js'
import { SessionCard } from './SessionPanels.jsx'
import { GEMS } from './teams.js'

const STATUS = {
  'lobby.idle': 'Wachtkamer',
  'opening.dark': 'Opening',
  'opening.boot': 'Opening',
  'opening.banner': 'Opening',
  'intro.select': 'Fase 1',
  'intro.answer': 'Fragment speelt · teams antwoorden',
  'intro.done': 'Alle antwoorden binnen',
  'transition.build': 'Overgang naar fase 2',
  'transition.ready': 'Tussenstand na fase 1',
  'reveal.select': 'Fase 2',
  'reveal.reveal': 'Onthulling op het label',
  'reveal.verdict': 'Teams zien hun resultaten',
  'reveal.place': 'Teams plaatsen op de tijdlijn',
  'reveal.result': 'Jaartal onthuld',
  'reveal.standings': 'Tussenstand',
  'finale.show': 'Finale',
}

function nextLabel(g) {
  const { phase, step, song } = g
  const last = song === g.songCount - 1
  if (phase === 'lobby') return 'Start de show'
  if (phase === 'opening') return 'Overslaan'
  if (phase === 'intro') return step === 'select' ? 'Overslaan' : step === 'answer' ? 'Antwoorden sluiten' : last ? 'Naar fase 2' : 'Volgend nummer'
  if (phase === 'transition') return step === 'build' ? 'Overslaan' : 'Start fase 2'
  if (phase === 'reveal') {
    if (step === 'place') return 'Tijdlijn sluiten'
    if (step === 'standings' || (step === 'result' && !standingsAfter(g, song))) return last ? 'Naar de finale' : 'Volgend nummer'
    return 'Volgende stap'
  }
  return 'Nieuw spel'
}

export default function OrganizerView({ g, dispatch, songs, song, advance, replayFragment, session }) {
  const TEAMS = teamsOf(g)
  const live = !!session
  const open = openJudgements(g)
  const openTotal = open.reduce((n, o) => n + o.open, 0)
  const waitsForJudging = openTotal > 0 && ((g.phase === 'intro' && g.step === 'done' && g.song === g.songCount - 1) || g.phase === 'transition')
  const blocked = g.phase === 'transition' && g.step === 'ready' && openTotal > 0
  const played = g.phase === 'intro' ? g.song : g.phase === 'lobby' || g.phase === 'opening' ? -1 : g.songCount - 1
  const [tab, setTab] = useState(Math.max(0, g.song))
  useEffect(() => setTab(Math.max(0, g.song)), [g.song, g.phase])
  const inGame = g.phase === 'intro' || g.phase === 'reveal'
  const phase2 = g.phase === 'reveal' || g.phase === 'finale' || (g.phase === 'transition' && openTotal === 0)
  const sc = scores(g)
  const t = Math.min(tab, Math.max(0, played))
  const showStandings = (g.phase === 'transition' && g.step === 'ready' && openTotal === 0) || (g.phase === 'reveal' && g.step === 'standings') || g.phase === 'finale'
  return (
    <div className="org">
      <div className="go-card">
        <div className="go-status">{STATUS[`${g.phase}.${g.step}`]}</div>
        {inGame ? (
          <div className="go-song">
            <span className="go-code">{code(g.song)}</span>
            <div>
              <b>{song.artist}</b>
              <i>{song.title}</i>
            </div>
            <span className="go-year">{song.year}</span>
          </div>
        ) : (
          <div className="go-song none">{g.phase === 'lobby' ? `${live ? (g.online ?? []).length : g.joined} / ${TEAMS.length} teams binnen` : `${g.songCount} nummers`}</div>
        )}
        <div className="go-actions">
          {inGame && (
            <button className="brass ghost" onClick={replayFragment}>
              ↻ Fragment
            </button>
          )}
          <button className="brass" onClick={advance} disabled={blocked}>
            <i className="jewel" />
            {nextLabel(g)}
          </button>
        </div>
        {(waitsForJudging || g.notice?.kind === 'judge') && openTotal > 0 && (
          <div className="go-warn">
            Nog <b>{openTotal}</b> te beoordelen: {open.map((o) => code(o.song)).join(', ')}
          </div>
        )}
        {g.phase !== 'lobby' && g.phase !== 'opening' && openTotal === 0 && (g.phase === 'intro' || g.phase === 'transition') && (
          <div className="go-okmsg">Alles beoordeeld ✓</div>
        )}
        <div className="go-lamps">
          {TEAMS.map((team) => (
            <div key={team.id} className={`go-lamp ${doneTeams(g).includes(team.id) || (g.phase === 'lobby' && (live ? g.online?.includes(team.id) : team.id < g.joined)) ? 'on' : ''} ${live && !g.online?.includes(team.id) ? 'offline' : ''}`} style={{ '--gem': GEMS[team.id] }} title={live ? (g.online?.includes(team.id) ? 'Telefoon verbonden' : 'Telefoon niet verbonden') : undefined}>
              <i className="gem" />
              <span>{team.name}</span>
              {live && !g.online?.includes(team.id) && <small className="go-off">offline</small>}
              {phase2 && <b>{fmtPoints(sc[team.id].total)}</b>}
            </div>
          ))}
        </div>
      </div>

      {showStandings && (
        <div className="go-card">
          <div className="p-head">
            <span className="c-eyebrow">{g.phase === 'finale' ? 'Eindstand' : g.phase === 'transition' ? 'Tussenstand na fase 1' : `Tussenstand na ${g.song + 1} nummers`}</span>
            <span className="p-hint">max {maxScore(g.songCount)}</span>
          </div>
          <div className="standings">
            {ranking(sc.map((r) => r.total), TEAMS).map((r) => (
              <div key={r.id} className="st" style={{ '--gem': GEMS[r.id] }}>
                <span className="st-rank">{r.rank}</span>
                <i className="gem" />
                <span className="st-name">{r.name}</span>
                {g.phase === 'reveal' && <span className="st-gain">+{fmtPoints(gainSince(g, g.song, r.id))}</span>}
                <span className="st-bar">
                  <i style={{ width: `${(r.total / maxScore(g.songCount)) * 100}%` }} />
                </span>
                <span className="st-score">{fmtPoints(r.total)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {live && g.phase === 'lobby' && (
        <div className="go-card">
          <SessionCard room={session.room} url={session.url} teams={TEAMS} online={g.online} status={session.status} compact />
        </div>
      )}

      {played >= 0 && (
        <div className="go-card judge">
          <div className="p-head">
            <span className="c-eyebrow">Beoordeling</span>
            <button className="brass ghost tiny" onClick={() => dispatch({ type: 'judgeAll', song: t })}>
              Suggesties overnemen
            </button>
          </div>
          <div className="go-tabs">
            {songs.slice(0, played + 1).map((_, i) => {
              const open = TEAMS.some((x) => g.judge[i][x.id].artist === null || g.judge[i][x.id].title === null)
              return (
                <button key={i} className={`go-tab ${i === t ? 'sel' : ''} ${open ? 'open' : 'done'}`} onClick={() => setTab(i)} title={open ? 'Nog niet volledig beoordeeld' : 'Beoordeeld'}>
                  {code(i)}
                  {open ? <i className="dot" /> : <i className="tick">✓</i>}
                </button>
              )
            })}
          </div>
          {!(inGame && t === g.song) && (
            <div className="go-correct">
              {songs[t].artist} · <i>{songs[t].title}</i>
            </div>
          )}
          {TEAMS.map((team) => {
            const a = g.answers[t][team.id]
            const pending = !a.submitted
            return (
              <div key={team.id} className="go-row" style={{ '--gem': GEMS[team.id] }}>
                <div className="go-team">
                  <i className="gem" />
                  {team.name}
                </div>
                {['artist', 'title'].map((f) => {
                  const v = g.judge[t][team.id][f]
                  const auto = verdictOf(g, t, team.id, f)
                  const sim = similarity(a[f], songs[t][f])
                  return (
                    <div key={f} className="go-cell">
                      <span className={`go-ans ${pending ? 'pending' : ''} ${a[f] ? '' : 'empty'}`}>{pending ? '…' : a[f] || 'leeg'}</span>
                      <span className={`go-hint ${sim >= 0.75 ? 'good' : sim > 0.4 ? 'maybe' : ''}`}>{pending || !a[f] ? '' : `${Math.round(sim * 100)}%`}</span>
                      <span className="go-rocker">
                        <button
                          className={v === true ? 'on ok' : v === null && auto.ok && !pending ? 'sug ok' : ''}
                          onClick={() => {
                            audio.play('click')
                            dispatch({ type: 'judge', song: t, team: team.id, field: f, value: v === true ? null : true })
                          }}
                          aria-label="Goed"
                        >
                          ✓
                        </button>
                        <button
                          className={v === HALF ? 'on half' : ''}
                          onClick={() => {
                            audio.play('click', 0, 0.9)
                            dispatch({ type: 'judge', song: t, team: team.id, field: f, value: v === HALF ? null : HALF })
                          }}
                          aria-label="Half goed"
                          title="Half goed: ½ punt (bijv. één van twee artiesten)"
                        >
                          ½
                        </button>
                        <button
                          className={v === false ? 'on bad' : v === null && !auto.ok && !pending ? 'sug bad' : ''}
                          onClick={() => {
                            audio.play('click', 0, 0.8)
                            dispatch({ type: 'judge', song: t, team: team.id, field: f, value: v === false ? null : false })
                          }}
                          aria-label="Fout"
                        >
                          ✕
                        </button>
                      </span>
                    </div>
                  )
                })}
              </div>
            )
          })}
          <p className="p-note small">Gestippeld = suggestie · alleen jouw oordeel telt</p>
        </div>
      )}
    </div>
  )
}
