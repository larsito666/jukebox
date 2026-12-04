// Voorbereidingsmodule voor de organisatie (computer): muzieklijst, bestanden koppelen,
// gegevens en hoezen, fragmenten instellen, opslag en back-up. Alles blijft lokaal.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Reorder } from 'motion/react'
import '@fontsource/playfair-display/400.css'
import '@fontsource/playfair-display/400-italic.css'
import '@fontsource/josefin-sans/400.css'
import '@fontsource/josefin-sans/600.css'
import '@fontsource/yellowtail'
import './prep.css'
import { AudioEngine } from '../audio/engine.js'
import { readMetadata } from '../audio/metadata.js'
import { db, getCover, getFile, loadQuiz, pruneUnused, putCover, putFile, requestPersistence, saveQuiz, storageEstimate } from './db.js'
import { ACCEPT, AUDIO_EXT, MAX_SONGS, STATUS_LABEL, autoMatch, decodeBackup, defaultQuiz, emptySong, encodeBackup, fmt, quizProblems, songStatus, uid } from './quiz.js'
import FragmentEditor from './FragmentEditor.jsx'

const mb = (b) => (b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0)

export default function PrepApp() {
  const [quiz, setQuiz] = useState(null)
  const [present, setPresent] = useState(new Set()) // fileIds die echt in de opslag staan
  const [covers, setCovers] = useState({}) // coverId → object-URL
  const [sel, setSel] = useState(null)
  const [busy, setBusy] = useState(null)
  const [toast, setToast] = useState(null)
  const [saved, setSaved] = useState(null)
  const [est, setEst] = useState(null)
  const quizRef = useRef(null)
  quizRef.current = quiz
  const needPrune = useRef(false)
  if (import.meta.env.DEV) window.__prep = { quiz, present }

  const say = (text, kind = 'ok') => {
    setToast({ text, kind, at: Date.now() })
  }
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 9000 : 5000)
    return () => clearTimeout(t)
  }, [toast])

  const refreshStorage = useCallback(async () => {
    setPresent(new Set(await db.keys('files')))
    setEst(await storageEstimate())
  }, [])

  const loadCovers = useCallback(async (q) => {
    const ids = [...new Set(q.songs.map((s) => s.coverId).concat((q.loose ?? []).map((l) => l.coverId)).filter(Boolean))]
    const out = {}
    for (const id of ids) {
      const rec = await getCover(id)
      if (rec?.blob) out[id] = URL.createObjectURL(rec.blob)
    }
    setCovers((old) => {
      Object.values(old).forEach((u) => URL.revokeObjectURL(u))
      return out
    })
  }, [])

  // Laden (of de standaardlijst aanmaken)
  useEffect(() => {
    ;(async () => {
      let q = await loadQuiz()
      if (!q) {
        q = defaultQuiz()
        await saveQuiz(q)
      }
      q.loose ??= []
      setQuiz(q)
      setSel(q.songs[0]?.id ?? null)
      await loadCovers(q)
      await refreshStorage()
    })().catch((e) => say(`Opslag niet beschikbaar: ${e.message}`, 'error'))
  }, [loadCovers, refreshStorage])

  // Automatisch opslaan
  useEffect(() => {
    if (!quiz) return
    const t = setTimeout(async () => {
      try {
        await saveQuiz(quiz)
        if (needPrune.current && !busy) {
          needPrune.current = false
          await pruneUnused(quiz)
          await refreshStorage()
        }
        setSaved(new Date())
      } catch (e) {
        say(`Opslaan mislukt: ${e.message}`, 'error')
      }
    }, 350)
    return () => clearTimeout(t)
  }, [quiz, busy, refreshStorage])

  const update = (fn) => setQuiz((q) => fn(structuredClone(q)))
  if (import.meta.env.DEV) window.__prepUpdate = update
  const patchSong = (id, patch) => update((q) => ((q.songs = q.songs.map((s) => (s.id === id ? { ...s, ...patch } : s))), q))

  // ───── Bestanden importeren ─────
  const addCoverBlob = async (blob) => {
    const id = uid()
    await putCover(id, { blob, type: blob.type })
    setCovers((c) => ({ ...c, [id]: URL.createObjectURL(blob) }))
    return id
  }

  const ingest = async (file) => {
    const meta = await readMetadata(file).catch(() => null)
    const duration = (await probeDuration(file)) ?? meta?.metaDuration ?? null
    const fileId = uid()
    await putFile(fileId, { blob: file, name: file.name, type: file.type, size: file.size, added: Date.now() })
    let coverId = null
    if (meta?.coverUrl) {
      coverId = await addCoverBlob(await fetch(meta.coverUrl).then((r) => r.blob()))
      URL.revokeObjectURL(meta.coverUrl)
    }
    return {
      key: fileId,
      name: file.name,
      meta,
      entry: { fileId, coverId, file: { name: file.name, size: file.size, type: file.type, duration }, tags: tagsOf(meta) },
    }
  }

  const importFiles = async (list) => {
    const files = [...list].filter((f) => AUDIO_EXT.test(f.name))
    const skipped = list.length - files.length
    if (!files.length) return say(skipped ? 'Alleen M4A, MP3 en WAV worden ondersteund' : 'Geen bestanden gekozen', 'error')
    setBusy(`${files.length} bestand(en) inlezen…`)
    try {
      await requestPersistence()
      const items = []
      for (const [i, f] of files.entries()) {
        setBusy(`Inlezen ${i + 1} / ${files.length}: ${f.name}`)
        items.push(await ingest(f))
      }
      const q = structuredClone(quizRef.current)
      // nummers waarvan het bestand uit de opslag verdwenen is, mogen ook opnieuw gekoppeld worden
      const stored = new Set(await db.keys('files'))
      const matches = autoMatch(q.songs.map((s) => (s.fileId && !stored.has(s.fileId) ? { ...s, fileId: null } : s)), items)
      const used = new Set(Object.values(matches))
      q.songs = q.songs.map((s) => (matches[s.id] ? linkEntry(s, items.find((it) => it.key === matches[s.id]).entry) : s))
      q.loose.push(...items.filter((it) => !used.has(it.key)).map((it) => it.entry))
      setQuiz(q)
      await refreshStorage()
      const linked = used.size
      say(`${files.length} bestand(en) ingelezen: ${linked} automatisch gekoppeld${files.length - linked ? `, ${files.length - linked} los (koppel ze hieronder)` : ''}${skipped ? ` · ${skipped} overgeslagen (geen M4A/MP3/WAV)` : ''}`)
      const first = q.songs.find((s) => matches[s.id])
      if (first) setSel(first.id)
    } catch (e) {
      say(`Importeren mislukt: ${e.message}${/quota/i.test(e.message) ? ' — de browseropslag is vol' : ''}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  /** Los bestand aan een nummer koppelen (eventueel vervangt het een bestaand bestand). */
  const linkLoose = (fileId, songId) =>
    update((q) => {
      const entry = q.loose.find((l) => l.fileId === fileId)
      q.loose = q.loose.filter((l) => l.fileId !== fileId)
      q.songs = q.songs.map((s) => {
        if (s.id !== songId) return s
        if (s.fileId) q.loose.push({ fileId: s.fileId, coverId: null, file: s.file, tags: s.tags }) // vorig bestand blijft bewaard
        return linkEntry(s, entry)
      })
      return q
    })

  const replaceFile = async (songId, file) => {
    if (!AUDIO_EXT.test(file.name)) return say('Alleen M4A, MP3 en WAV worden ondersteund', 'error')
    setBusy(`Inlezen: ${file.name}`)
    try {
      const it = await ingest(file)
      update((q) => {
        q.songs = q.songs.map((s) => (s.id === songId ? linkEntry({ ...s, fileId: null }, it.entry) : s))
        return q
      })
      needPrune.current = true
      await refreshStorage()
      say(`${file.name} gekoppeld`)
    } catch (e) {
      say(`Inlezen mislukt: ${e.message}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  // ───── Nummers ─────
  const addSong = () => {
    if (quiz.songs.length >= MAX_SONGS) return
    const s = emptySong()
    update((q) => (q.songs.push(s), q))
    setSel(s.id)
  }
  const removeSong = (id) => {
    const s = quiz.songs.find((x) => x.id === id)
    if (!confirm(`“${s.title || 'Naamloos nummer'}” verwijderen?${s.fileId ? '\nHet muziekbestand blijft bewaard bij de losse bestanden.' : ''}`)) return
    update((q) => {
      q.songs = q.songs.filter((x) => x.id !== id)
      if (s.fileId) q.loose.push({ fileId: s.fileId, coverId: s.coverId, file: s.file, tags: s.tags })
      return q
    })
    if (sel === id) setSel(quiz.songs.find((x) => x.id !== id)?.id ?? null)
  }
  const move = (id, d) =>
    update((q) => {
      const i = q.songs.findIndex((s) => s.id === id)
      const j = i + d
      if (j < 0 || j >= q.songs.length) return q
      ;[q.songs[i], q.songs[j]] = [q.songs[j], q.songs[i]]
      return q
    })
  const newFromLoose = (fileId) => {
    if (quiz.songs.length >= MAX_SONGS) return say(`Maximaal ${MAX_SONGS} nummers`, 'error')
    const l = quiz.loose.find((x) => x.fileId === fileId)
    const s = linkEntry(emptySong({ title: l.tags?.title ?? '', artist: l.tags?.artist ?? '', year: l.tags?.year ? +l.tags.year : null }), l)
    update((q) => ((q.loose = q.loose.filter((x) => x.fileId !== fileId)), q.songs.push(s), q))
    setSel(s.id)
  }
  const dropLoose = (fileId) => {
    update((q) => ((q.loose = q.loose.filter((x) => x.fileId !== fileId)), q))
    needPrune.current = true
  }

  // ───── Back-up ─────
  const exportBackup = async () => {
    setBusy('Back-up maken…')
    try {
      const blobs = new Map()
      for (const s of quiz.songs.concat(quiz.loose)) {
        if (s.fileId && !blobs.has(s.fileId)) {
          const f = await getFile(s.fileId)
          if (f) blobs.set(s.fileId, { blob: f.blob, name: f.name, type: f.type, kind: 'file' })
        }
        if (s.coverId && !blobs.has(s.coverId)) {
          const c = await getCover(s.coverId)
          if (c) blobs.set(s.coverId, { blob: c.blob, type: c.type, kind: 'cover' })
        }
      }
      const out = encodeBackup(quiz, blobs)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(out)
      a.download = `jukebox-quiz-${new Date().toISOString().slice(0, 10)}.jbq`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
      const missing = quiz.songs.filter((s) => s.fileId && !blobs.has(s.fileId)).length
      say(`Back-up gemaakt: ${a.download} (${mb(out.size)} MB, ${[...blobs.values()].filter((b) => b.kind === 'file').length} muziekbestanden)${missing ? ` · let op: ${missing} bestand(en) ontbraken` : ''}`, missing ? 'error' : 'ok')
    } catch (e) {
      say(`Back-up mislukt: ${e.message}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  const importBackup = async (file) => {
    setBusy('Back-up lezen…')
    try {
      const { quiz: q, blobs, created } = await decodeBackup(file)
      const files = [...blobs.values()].filter((b) => b.kind === 'file').length
      if (!confirm(`Back-up van ${created?.slice(0, 10) ?? 'onbekende datum'} met ${q.songs.length} nummers en ${files} muziekbestanden terugzetten?\nDe huidige quiz in deze browser wordt vervangen.`)) return
      await requestPersistence()
      setBusy('Back-up terugzetten…')
      await db.clear('files')
      await db.clear('covers')
      for (const [id, b] of blobs) {
        if (b.kind === 'file') await putFile(id, { blob: b.blob, name: b.name, type: b.type, size: b.blob.size, added: Date.now() })
        else await putCover(id, { blob: b.blob, type: b.type })
      }
      q.loose ??= []
      await saveQuiz(q)
      setQuiz(q)
      setSel(q.songs[0]?.id ?? null)
      await loadCovers(q)
      await refreshStorage()
      say(`Back-up teruggezet: ${q.songs.length} nummers, ${files} muziekbestanden`)
    } catch (e) {
      say(`Back-up terugzetten mislukt: ${e.message}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  // Bestanden op de pagina slepen
  const onDrop = (e) => {
    e.preventDefault()
    const list = [...(e.dataTransfer?.files ?? [])]
    const backup = list.find((f) => /\.jbq$/i.test(f.name))
    if (backup) importBackup(backup)
    else if (list.length) importFiles(list)
  }

  const problems = useMemo(() => (quiz ? quizProblems(quiz, present) : []), [quiz, present])
  if (!quiz) return <div className="prep loading">Voorbereiding laden…</div>
  const song = quiz.songs.find((s) => s.id === sel)
  const missingStored = quiz.songs.filter((s) => s.fileId && !present.has(s.fileId))
  const readyCount = quiz.songs.filter((s) => songStatus(s, present) === 'ready').length

  return (
    <div className="prep" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <header className="pr-top">
        <div className="pr-brand">
          <span className="pr-script">Jukebox</span>
          <span className="pr-sub">Voorbereiding</span>
        </div>
        <input className="pr-name" value={quiz.name} onChange={(e) => update((q) => ((q.name = e.target.value), q))} aria-label="Naam van de quiz" />
        <div className="pr-actions">
          <FileButton className="pbtn primary" accept={ACCEPT} multiple onFiles={importFiles}>
            ＋ Muziekbestanden importeren
          </FileButton>
          <button className="pbtn" onClick={exportBackup}>
            ⤓ Back-up exporteren
          </button>
          <FileButton className="pbtn" accept=".jbq" onFiles={(l) => l[0] && importBackup(l[0])}>
            ⤒ Back-up terugzetten
          </FileButton>
          <a className={`pbtn play ${problems.length ? 'warn' : ''}`} href="#/organisatie">
            ▶ Speel deze quiz
          </a>
        </div>
      </header>

      <div className="pr-status">
        <span className={`pr-count ${readyCount === quiz.songs.length ? 'ok' : ''}`}>
          {readyCount} / {quiz.songs.length} nummers volledig voorbereid
        </span>
        <span className="pr-saved">{saved ? `Automatisch opgeslagen ${saved.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'Opslaan…'}</span>
        {est && (
          <span className={`pr-store ${est.quota && est.usage / est.quota > 0.8 ? 'warn' : ''}`} title={est.persisted ? 'De browser bewaart deze opslag permanent' : 'De browser kan deze opslag bij ruimtegebrek opruimen; maak een back-up'}>
            Opslag {mb(est.usage)} MB{est.quota ? ` van ${(est.quota / 1024 ** 3).toFixed(est.quota < 10 * 1024 ** 3 ? 1 : 0)} GB` : ''} · {est.persisted ? 'permanent' : 'niet gegarandeerd'}
          </span>
        )}
        <a className="pr-link" href="#/">
          Demo
        </a>
        <a className="pr-link" href="#/audiotest">
          Audiotest
        </a>
      </div>

      {missingStored.length > 0 && (
        <div className="pr-alert">
          ⚠ {missingStored.length} muziekbestand(en) staan niet meer in de opslag van deze browser: {missingStored.map((s) => s.title || 'naamloos').join(', ')}. Importeer ze opnieuw of zet een back-up terug.
        </div>
      )}

      <main className="pr-main">
        <aside className="pr-list">
          <Reorder.Group axis="y" values={quiz.songs.map((s) => s.id)} onReorder={(ids) => update((q) => ((q.songs = ids.map((id) => q.songs.find((s) => s.id === id))), q))} className="pr-songs">
            {quiz.songs.map((s, i) => {
              const status = songStatus(s, present)
              return (
                <Reorder.Item key={s.id} value={s.id} className={`pr-song ${s.id === sel ? 'sel' : ''} st-${status}`} onClick={() => setSel(s.id)}>
                  <span className="ps-grip" title="Slepen om de volgorde te wijzigen">⋮⋮</span>
                  <span className="ps-n">{i + 1}</span>
                  <span className="ps-cover">{s.coverId && covers[s.coverId] ? <img src={covers[s.coverId]} alt="" /> : <i />}</span>
                  <span className="ps-text">
                    <b>{s.title || 'Naamloos nummer'}</b>
                    <small>
                      {s.artist || '–'} · {s.year || '????'}
                    </small>
                    <em className={`chip ${status}`}>{STATUS_LABEL[status]}</em>
                  </span>
                  <span className="ps-move">
                    <button onClick={(e) => (e.stopPropagation(), move(s.id, -1))} disabled={i === 0} aria-label="Omhoog">
                      ▲
                    </button>
                    <button onClick={(e) => (e.stopPropagation(), move(s.id, 1))} disabled={i === quiz.songs.length - 1} aria-label="Omlaag">
                      ▼
                    </button>
                  </span>
                </Reorder.Item>
              )
            })}
          </Reorder.Group>
          <button className="pbtn ghost wide" onClick={addSong} disabled={quiz.songs.length >= MAX_SONGS}>
            ＋ Nummer toevoegen {quiz.songs.length >= MAX_SONGS ? `(maximaal ${MAX_SONGS})` : `(${quiz.songs.length}/${MAX_SONGS})`}
          </button>

          {quiz.loose.length > 0 && (
            <section className="pr-loose">
              <h3>Losse bestanden ({quiz.loose.length})</h3>
              <p>Niet automatisch gekoppeld. Kies bij welk nummer ze horen.</p>
              {quiz.loose.map((l) => (
                <div key={l.fileId} className="pl-item">
                  <div className="pl-name">
                    <b>{l.file?.name}</b>
                    <small>
                      {[l.tags?.artist, l.tags?.title].filter(Boolean).join(' – ') || 'geen tags'} · {fmt(l.file?.duration, 0)}
                      {!present.has(l.fileId) && ' · ontbreekt'}
                    </small>
                  </div>
                  <select value="" onChange={(e) => e.target.value === '__new' ? newFromLoose(l.fileId) : e.target.value && linkLoose(l.fileId, e.target.value)}>
                    <option value="">Koppel aan…</option>
                    {quiz.songs.map((s, i) => (
                      <option key={s.id} value={s.id}>
                        {i + 1}. {s.title || 'Naamloos'}
                        {s.fileId ? ' (vervangt)' : ''}
                      </option>
                    ))}
                    {quiz.songs.length < MAX_SONGS && <option value="__new">＋ Nieuw nummer</option>}
                  </select>
                  <button className="pbtn tiny ghost" onClick={() => dropLoose(l.fileId)} title="Bestand verwijderen">
                    ✕
                  </button>
                </div>
              ))}
            </section>
          )}
          <p className="pr-hint">Tip: sleep muziekbestanden of een back-up (.jbq) direct op dit venster.</p>
        </aside>

        <section className="pr-detail">
          {song ? (
            <SongDetail
              key={song.id}
              song={song}
              index={quiz.songs.indexOf(song)}
              present={present}
              coverUrl={covers[song.coverId]}
              patch={(p) => patchSong(song.id, p)}
              onReplace={(f) => replaceFile(song.id, f)}
              onRemove={() => removeSong(song.id)}
              addCoverBlob={addCoverBlob}
              say={say}
            />
          ) : (
            <div className="pr-empty">Kies links een nummer.</div>
          )}
        </section>
      </main>

      {problems.length > 0 && (
        <details className="pr-problems">
          <summary>
            Nog {problems.length} punt{problems.length === 1 ? '' : 'en'} voordat de quiz speelklaar is
          </summary>
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </details>
      )}

      {busy && <div className="pr-busy">{busy}</div>}
      {toast && (
        <div className={`pr-toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  )
}

// ───────────────────────── Eén nummer ─────────────────────────
const engine = new AudioEngine()
if (import.meta.env.DEV) window.__prepEngine = engine

function SongDetail({ song, index, present, coverUrl, patch, onReplace, onRemove, addCoverBlob, say }) {
  const [buffer, setBuffer] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [active, setActive] = useState(song.quiz ? (song.reveal ? 'quiz' : 'reveal') : 'quiz')
  const status = songStatus(song, present)
  const missing = song.fileId && !present.has(song.fileId)

  // Alleen het geopende nummer wordt gedecodeerd
  useEffect(() => {
    setBuffer(null)
    setError(null)
    if (!song.fileId || missing) return
    let alive = true
    setLoading(true)
    ;(async () => {
      const rec = await getFile(song.fileId)
      if (!rec) throw new Error('Bestand niet gevonden in de opslag')
      const buf = await engine.load(rec.blob)
      if (!alive) return
      setBuffer(buf)
      if (!song.file?.duration || Math.abs(song.file.duration - buf.duration) > 0.05) patch({ file: { ...song.file, duration: buf.duration } })
    })()
      .catch((e) => alive && setError(`Kan dit bestand niet afspelen: ${e.message}`))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
      engine.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song.fileId, missing])

  const coverFromFile = async () => {
    const rec = await getFile(song.fileId)
    const meta = await readMetadata(new File([rec.blob], rec.name, { type: rec.type })).catch(() => null)
    if (!meta?.coverUrl) return say('Geen albumhoes gevonden in het bestand', 'error')
    const blob = await fetch(meta.coverUrl).then((r) => r.blob())
    URL.revokeObjectURL(meta.coverUrl)
    patch({ coverId: await addCoverBlob(blob), coverSource: 'bestand' })
  }

  return (
    <div className="sd">
      <div className="sd-head">
        <span className="sd-n">{index + 1}</span>
        <div className="sd-fields">
          <label>
            <span>Titel</span>
            <input value={song.title} onChange={(e) => patch({ title: e.target.value })} />
          </label>
          <label>
            <span>Artiest</span>
            <input value={song.artist} onChange={(e) => patch({ artist: e.target.value })} />
          </label>
          <label className="year">
            <span>Jaar</span>
            <input inputMode="numeric" value={song.year ?? ''} onChange={(e) => patch({ year: e.target.value.replace(/\D/g, '').slice(0, 4) ? +e.target.value.replace(/\D/g, '').slice(0, 4) : null })} />
          </label>
        </div>
        <div className="sd-cover">
          {coverUrl ? <img src={coverUrl} alt="Albumhoes" /> : <div className="sd-nocover">Geen hoes</div>}
          <div className="sd-cover-btns">
            {song.fileId && !missing && (
              <button className="pbtn tiny" onClick={coverFromFile}>
                Uit bestand
              </button>
            )}
            <FileButton
              className="pbtn tiny"
              accept="image/*"
              onFiles={async (l) => l[0] && patch({ coverId: await addCoverBlob(l[0]), coverSource: 'handmatig' })}
            >
              Afbeelding…
            </FileButton>
            {song.coverId && (
              <button className="pbtn tiny ghost" onClick={() => patch({ coverId: null, coverSource: null })}>
                Weg
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="sd-note">Jaartal = eerste officiële release van het nummer (niet de single of een latere remaster).</p>

      <div className={`sd-file ${missing || !song.fileId ? 'missing' : ''}`}>
        <div>
          <b>{song.file?.name ?? 'Geen muziekbestand gekoppeld'}</b>
          {song.file && (
            <small>
              {fmt(song.file.duration, 1)} · {mb(song.file.size ?? 0)} MB
              {song.tags && (song.tags.artist || song.tags.title) && (
                <>
                  {' '}
                  · tags: {[song.tags.artist, song.tags.title].filter(Boolean).join(' – ')}
                  {song.tags.year ? ` (${song.tags.year})` : ''}
                  {song.tags.album ? ` · ${song.tags.album}` : ''}
                </>
              )}
            </small>
          )}
          {missing && <small className="err">Dit bestand staat niet meer in de opslag. Koppel het opnieuw.</small>}
        </div>
        <span className={`chip ${status}`}>{STATUS_LABEL[status]}</span>
        <FileButton className="pbtn" accept={ACCEPT} onFiles={(l) => l[0] && onReplace(l[0])}>
          {song.fileId ? 'Ander bestand…' : 'Bestand kiezen…'}
        </FileButton>
        <button className="pbtn ghost" onClick={onRemove}>
          Nummer verwijderen
        </button>
      </div>

      {loading && <div className="sd-loading">Golfvorm laden…</div>}
      {error && <div className="pr-alert">{error}</div>}
      {buffer && (
        <FragmentEditor
          buffer={buffer}
          engine={engine}
          fragments={{ quiz: song.quiz, reveal: song.reveal }}
          active={active}
          setActive={setActive}
          onChange={(kind, f) => patch({ [kind]: f })}
        />
      )}
      {!song.fileId && <div className="sd-placeholder">Koppel eerst een muziekbestand; daarna stel je hier het quizfragment en het onthullingsfragment in.</div>}
    </div>
  )
}

// ───────────────────────── Hulpjes ─────────────────────────
function FileButton({ children, onFiles, accept, multiple, className }) {
  const ref = useRef(null)
  return (
    <>
      <button className={className} onClick={() => ref.current.click()}>
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        hidden
        accept={accept}
        multiple={multiple}
        onChange={(e) => {
          const list = [...e.target.files]
          e.target.value = ''
          onFiles(list)
        }}
      />
    </>
  )
}

function tagsOf(meta) {
  if (!meta) return null
  return { title: meta.title ?? null, artist: meta.artist ?? null, year: meta.year ?? null, album: meta.album ?? null }
}

/** Gekoppeld bestand op een nummer zetten; fragmenten die buiten het nieuwe bestand vallen vervallen. */
function linkEntry(song, e) {
  const d = e.file?.duration
  const fits = (f) => (f && (!d || f.end <= d) ? f : null)
  return {
    ...song,
    fileId: e.fileId,
    file: e.file,
    tags: e.tags ?? null,
    coverId: song.coverId ?? e.coverId ?? null,
    coverSource: song.coverId ? song.coverSource : e.coverId ? 'bestand' : null,
    quiz: fits(song.quiz),
    reveal: fits(song.reveal),
  }
}

/** Duur zonder te decoderen (metadata van het audio-element). */
function probeDuration(file) {
  return new Promise((resolve) => {
    const a = new Audio()
    const url = URL.createObjectURL(file)
    const done = (v) => {
      URL.revokeObjectURL(url)
      resolve(v)
    }
    a.preload = 'metadata'
    a.onloadedmetadata = () => done(isFinite(a.duration) ? a.duration : null)
    a.onerror = () => done(null)
    setTimeout(() => done(null), 8000)
    a.src = url
  })
}
