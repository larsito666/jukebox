// Privéopslag van de voorbereide quiz in Supabase Storage (bucket 'jukebox-quiz', alleen de
// ingelogde organisator; zie supabase/migrations/20261204120000_quiz_opslag.sql).
//
//   <user-id>/quiz.json        instellingen: volgorde, gegevens, fragmenten + lijst van bestanden
//   <user-id>/files/<fileId>   muziekbestanden (elk apart: max. 50 MB per bestand)
//   <user-id>/covers/<id>      albumhoezen
//
// Lokaal blijft IndexedDB de speelbron (db.js): de muziek wordt vóór het spel volledig binnengehaald,
// tijdens het spel is geen internet nodig voor de muziek. Bestanden hebben een vaste id, dus alleen
// wat ontbreekt gaat over de lijn. Wat er gebeurt bepaalt syncPlan (zuiver, getest in cloud.test.js);
// een onvolledige of lege lokale quiz overschrijft nooit de cloudversie.
import { useCallback, useEffect, useRef, useState } from 'react'
import { client } from '../net/transport.js'
import { db, getCover, getFile, loadQuiz, pruneUnused, putCover, putFile, requestPersistence } from './db.js'
import { quizProblems } from './quiz.js'

const BUCKET = 'jukebox-quiz'
const SYNC_KEY = 'cloud' // in store 'quiz': { hash } van de cloudversie waar deze browser het laatst gelijk mee was

/** Het deel van de quiz dat de cloud bewaart (losse, ongekoppelde bestanden blijven lokaal). */
export const quizContent = (q) => ({ format: q.format, version: q.version, name: q.name, songs: q.songs })

const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v ?? null))

/** Vingerafdruk van de inhoud (volgorde van velden maakt niet uit). */
export function quizHash(q) {
  const s = canon(quizContent(q))
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}-${s.length}`
}

/**
 * Wat moet er gebeuren?
 *   local     lokale quiz (of null), complete = speelklaar met alle bestanden aanwezig
 *   base      hash van de cloudversie waar deze browser het laatst gelijk mee was (of null)
 *   cloud     hash van de cloudversie (of null als er nog niets in de cloud staat)
 * Uitkomst: 'upload' | 'download' | 'ok' | 'protect' (lokaal gewijzigd maar onvolledig: cloud
 * blijft staan) | 'conflict' (beide gewijzigd: de organisator kiest) | 'none' (niets te doen/bewaren).
 */
export function syncPlan({ local, complete, base, cloud }) {
  const empty = !local?.songs?.length
  if (!cloud) return !empty && complete ? 'upload' : 'none'
  if (empty) return 'download'
  const mine = quizHash(local)
  if (mine === cloud) return complete ? 'ok' : 'download' // zelfde quiz; ontbrekende bestanden ophalen
  if (base === cloud) return complete ? 'upload' : 'protect' // alleen hier gewijzigd
  if (base && mine === base) return 'download' // alleen elders gewijzigd
  return complete ? 'conflict' : 'download'
}

const path = (uid, ...p) => [uid, ...p].join('/')

async function userId(sb) {
  const { data } = await sb.auth.getSession()
  const uid = data.session?.user?.id
  if (!uid || data.session.user.is_anonymous) throw new Error('Niet ingelogd als organisator')
  return uid
}

const notFound = (e) => /not.?found|404|does not exist/i.test(`${e?.message ?? ''} ${e?.statusCode ?? ''} ${e?.status ?? ''}`)

async function readManifest(sb, uid) {
  const { data, error } = await sb.storage.from(BUCKET).download(path(uid, 'quiz.json'))
  if (error) {
    if (notFound(error)) return null
    throw error
  }
  const m = JSON.parse(await data.text())
  if (m?.format !== 'jukebox-cloud' || !m.quiz?.songs) throw new Error('Onbekend formaat in de cloud')
  return m
}

async function listSizes(sb, uid, dir) {
  const { data, error } = await sb.storage.from(BUCKET).list(path(uid, dir), { limit: 1000 })
  if (error) throw error
  return new Map((data ?? []).filter((o) => o.id).map((o) => [o.name, o.metadata?.size ?? null]))
}

async function localState() {
  const local = await loadQuiz()
  const present = new Set(await db.keys('files'))
  const complete = !!local?.songs?.length && quizProblems(local, present).length === 0
  const base = (await db.get('quiz', SYNC_KEY))?.hash ?? null
  return { local, present, complete, base }
}

/** Lokale quiz naar de cloud: eerst ontbrekende bestanden, dan pas quiz.json, dan opruimen. */
async function upload(sb, uid, local, progress) {
  const songs = local.songs
  const fileIds = [...new Set(songs.map((s) => s.fileId).filter(Boolean))]
  const coverIds = [...new Set(songs.map((s) => s.coverId).filter(Boolean))]
  const have = { files: await listSizes(sb, uid, 'files'), covers: await listSizes(sb, uid, 'covers') }
  const manifest = { format: 'jukebox-cloud', version: 1, hash: quizHash(local), saved: new Date().toISOString(), quiz: quizContent(local), files: {}, covers: {} }
  const todo = []
  for (const id of fileIds) {
    const rec = await getFile(id)
    if (!rec?.blob) throw new Error('Een muziekbestand ontbreekt lokaal')
    manifest.files[id] = { name: rec.name ?? null, type: rec.type || rec.blob.type || null, size: rec.blob.size }
    if (have.files.get(id) !== rec.blob.size) todo.push(['files', id, rec.blob, manifest.files[id].type])
  }
  for (const id of coverIds) {
    const rec = await getCover(id)
    if (!rec?.blob) continue
    manifest.covers[id] = { type: rec.type || rec.blob.type || null }
    if (have.covers.get(id) !== rec.blob.size) todo.push(['covers', id, rec.blob, manifest.covers[id].type])
  }
  for (const [i, [dir, id, blob, type]] of todo.entries()) {
    progress({ done: i, total: todo.length })
    const { error } = await sb.storage.from(BUCKET).upload(path(uid, dir, id), blob, { upsert: true, contentType: type || 'application/octet-stream' })
    if (error) throw error
  }
  progress({ done: todo.length, total: todo.length })
  const json = new Blob([JSON.stringify(manifest)], { type: 'application/json' })
  const { error } = await sb.storage.from(BUCKET).upload(path(uid, 'quiz.json'), json, { upsert: true, contentType: 'application/json', cacheControl: '0' })
  if (error) throw error
  await db.put('quiz', SYNC_KEY, { hash: manifest.hash, at: Date.now() })
  // Bestanden die geen nummer meer gebruikt opruimen (pas ná de nieuwe quiz.json)
  const stale = [...[...have.files.keys()].filter((k) => !manifest.files[k]).map((k) => path(uid, 'files', k)), ...[...have.covers.keys()].filter((k) => !manifest.covers[k]).map((k) => path(uid, 'covers', k))]
  if (stale.length) await sb.storage.from(BUCKET).remove(stale)
}

/** Cloudversie naar deze browser: eerst alle bestanden, dan pas de quiz zelf vervangen. */
async function download(sb, uid, manifest, progress) {
  await requestPersistence()
  const present = new Set(await db.keys('files'))
  const covers = new Set(await db.keys('covers'))
  const todo = [
    ...Object.entries(manifest.files).filter(([id]) => !present.has(id)).map(([id, m]) => ['files', id, m]),
    ...Object.entries(manifest.covers).filter(([id]) => !covers.has(id)).map(([id, m]) => ['covers', id, m]),
  ]
  for (const [i, [dir, id, m]] of todo.entries()) {
    progress({ done: i, total: todo.length })
    const { data, error } = await sb.storage.from(BUCKET).download(path(uid, dir, id))
    if (error) throw error
    const blob = m.type && data.type !== m.type ? new Blob([data], { type: m.type }) : data
    if (dir === 'files') await putFile(id, { blob, name: m.name, type: m.type ?? blob.type, size: blob.size, added: Date.now() })
    else await putCover(id, { blob, type: m.type ?? blob.type })
  }
  progress({ done: todo.length, total: todo.length })
  const old = await loadQuiz()
  const quiz = { ...manifest.quiz, loose: old?.loose ?? [], updated: Date.now() }
  await db.put('quiz', 'current', quiz)
  await db.put('quiz', SYNC_KEY, { hash: manifest.hash, at: Date.now() })
  await pruneUnused(quiz)
}

/**
 * Houdt de quiz van de ingelogde organisator gelijk met de cloud. `onChanged` wordt aangeroepen
 * als de lokale quiz is vervangen (dan opnieuw laden). Geeft de status + keuzes bij een conflict.
 */
export function useCloudQuiz(active, onChanged) {
  const [st, setSt] = useState({ state: 'idle' })
  const changed = useRef(onChanged)
  changed.current = onChanged
  const busy = useRef(false)

  const run = useCallback(async (force = null) => {
    const sb = client('org')
    if (!sb || busy.current) return
    busy.current = true
    try {
      setSt({ state: 'checking' })
      const uid = await userId(sb)
      const manifest = await readManifest(sb, uid)
      const { local, complete, base } = await localState()
      const plan = force ?? syncPlan({ local, complete, base, cloud: manifest?.hash ?? null })
      if (plan === 'upload') {
        if (!complete) throw new Error('De quiz in deze browser is niet volledig voorbereid')
        await upload(sb, uid, local, (p) => setSt({ state: 'up', ...p }))
        setSt({ state: 'ok' })
      } else if (plan === 'download') {
        if (!manifest) throw new Error('Er staat nog geen quiz in de cloud')
        await download(sb, uid, manifest, (p) => setSt({ state: 'down', ...p }))
        setSt({ state: 'ok' })
        changed.current?.()
      } else {
        if (plan === 'ok' && base !== manifest.hash) await db.put('quiz', SYNC_KEY, { hash: manifest.hash, at: Date.now() })
        setSt({ state: plan })
      }
    } catch (e) {
      setSt({ state: 'error', error: /fetch|network|Failed/i.test(e?.message ?? '') ? 'geen internetverbinding' : (e?.message ?? String(e)) })
    } finally {
      busy.current = false
    }
  }, [])

  useEffect(() => {
    if (active) run()
  }, [active, run])

  return { ...st, retry: () => run(), useCloud: () => run('download'), useLocal: () => run('upload') }
}
