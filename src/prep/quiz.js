// Model van een voorbereide quiz (zuivere functies, getest in quiz.test.js).
import { normalize, similarity } from '../demo/data.js'

export const MAX_SONGS = 15
export const MIN_FRAGMENT = 0.1 // seconden
export const ACCEPT = '.m4a,.mp3,.wav,audio/mp4,audio/x-m4a,audio/mpeg,audio/wav,audio/x-wav'
export const AUDIO_EXT = /\.(m4a|mp3|wav)$/i

/** Afspeelinstellingen per fragmentsoort (ook gebruikt voor het voorbeeld in de editor). */
export const FADES = {
  quiz: (len) => ({ fadeIn: Math.min(0.02, len / 10), fadeOut: Math.min(0.25, len * 0.15) }),
  reveal: (len) => ({ fadeIn: Math.min(0.3, len / 10), fadeOut: Math.min(1.2, len * 0.1) }),
}

/** Vooraf ingevulde muzieklijst (jaartal = eerste officiële release; handmatig aan te passen). */

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`)

export function emptySong(patch = {}) {
  return { id: uid(), title: '', artist: '', year: null, fileId: null, file: null, coverId: null, coverSource: null, quiz: null, reveal: null, ...patch }
}

export function defaultQuiz() {
  return {
    format: 'jukebox-quiz',
    version: 1,
    name: 'Muziekquiz',
    songs: [], // de echte quiz komt uit de eigen bestanden of een back-up, nooit uit de broncode
    loose: [], // geïmporteerde bestanden die (nog) niet gekoppeld zijn: { fileId, file, meta }
  }
}

// ───────────────────────── Status ─────────────────────────
export const validFragment = (f, duration) => !!f && f.end - f.start >= MIN_FRAGMENT - 1e-9 && f.start >= 0 && (!duration || f.end <= duration + 0.05)

/**
 * Status van een nummer: 'missing' (geen bestand of bestand kwijt), 'fragments' (fragmenten
 * nog niet ingesteld), 'details' (artiest/titel/jaartal onvolledig) of 'ready'.
 */
export function songStatus(song, presentFiles) {
  if (!song.fileId || (presentFiles && !presentFiles.has(song.fileId))) return 'missing'
  const d = song.file?.duration
  if (!validFragment(song.quiz, d) || !validFragment(song.reveal, d)) return 'fragments'
  if (!song.title.trim() || !song.artist.trim() || !song.year) return 'details'
  return 'ready'
}

export const STATUS_LABEL = {
  missing: 'Muziekbestand ontbreekt',
  fragments: 'Fragmenten nog niet ingesteld',
  details: 'Gegevens onvolledig',
  ready: 'Volledig voorbereid',
}

/** Problemen die het spelen van de quiz in de weg staan. */
export function quizProblems(quiz, presentFiles) {
  const problems = []
  if (quiz.songs.length < 2) problems.push('De quiz heeft minstens 2 nummers nodig')
  if (quiz.songs.length > MAX_SONGS) problems.push(`Maximaal ${MAX_SONGS} nummers`)
  quiz.songs.forEach((s, i) => {
    const st = songStatus(s, presentFiles)
    if (st !== 'ready') problems.push(`${i + 1}. ${s.title || 'Naamloos'}: ${STATUS_LABEL[st].toLowerCase()}${s.fileId && presentFiles && !presentFiles.has(s.fileId) ? ' (bestand niet meer in de opslag)' : ''}`)
  })
  return problems
}

// ───────────────────────── Automatisch koppelen ─────────────────────────
/** Artiest/titel uit een bestandsnaam halen ("01 Artiest - Titel.m4a"). */
export function parseFileName(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\s*\d{1,3}[\s.\-_)]+/, '').trim()
  const parts = base.split(/\s+[-–—]\s+/)
  if (parts.length >= 2) return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim(), raw: base }
  return { artist: '', title: base, raw: base }
}

/** Toevoegingen weghalen: "(feat. X)", "[Live]", " - Remastered 2001". */
export const cleanTitle = (t) => String(t).replace(/\s*[([].*?[)\]]/g, '').replace(/\s+[-–—]\s+.*(remaster|version|versie|edit|mix|live|mono|stereo).*$/i, '').trim()

/** Hoe goed past een bestand (metadata + bestandsnaam) bij een nummer uit de lijst? 0..1 */
export function matchScore(song, meta, fileName) {
  const fromName = parseFileName(fileName)
  const titles = [meta?.title, fromName.title].filter(Boolean)
  const artists = [meta?.artist, fromName.artist].filter(Boolean)
  const want = normalize(song.title)
  const t = Math.max(0, ...titles.map((x) => Math.max(similarity(x, song.title), similarity(cleanTitle(x), song.title))))
  const a = artists.length ? Math.max(0, ...artists.map((x) => Math.max(similarity(x, song.artist), similarity(cleanTitle(x), song.artist)))) : 0.5
  // lijsttitel komt voor in de bestandstitel of -naam ("... (feat. X)", "... - Remastered 2001")
  const inside = [...titles, fromName.raw].some((x) => (" " + normalize(x) + " ").includes(" " + want + " "))
  const contains = inside && want.length >= 4 ? 0.9 : 0
  const title = Math.max(t, contains)
  if (title < 0.7) return 0
  return title * 0.7 + a * 0.3
}

/**
 * Koppel bestanden aan nummers zonder bestand. Elk paar wordt één keer gebruikt; de beste
 * combinaties eerst. `entries` = [{ key, meta, name }]. Geeft { [songId]: key } terug.
 */
export function autoMatch(songs, entries, threshold = 0.72) {
  const pairs = []
  for (const s of songs) {
    if (s.fileId) continue
    for (const e of entries) {
      const score = matchScore(s, e.meta, e.name)
      if (score >= threshold) pairs.push({ song: s.id, key: e.key, score })
    }
  }
  pairs.sort((x, y) => y.score - x.score)
  const out = {}
  const usedKeys = new Set()
  for (const p of pairs) {
    if (out[p.song] || usedKeys.has(p.key)) continue
    out[p.song] = p.key
    usedKeys.add(p.key)
  }
  return out
}

// ───────────────────────── Tijd ─────────────────────────
/** 83.45 → "1:23.45" */
export function fmt(t, digits = 2) {
  if (t == null || !isFinite(t)) return '–'
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(digits).padStart(digits ? 3 + digits : 2, '0')}`
}

/** "1:23.4", "83.4", "83,4" → seconden (of null) */
export function parseTime(str) {
  const v = String(str).trim().replace(',', '.')
  if (!v) return null
  const m = v.match(/^(?:(\d+):)?(\d+(?:\.\d*)?)$/)
  if (!m) return null
  return (m[1] ? +m[1] * 60 : 0) + +m[2]
}

export const round2 = (t) => Math.round(t * 100) / 100

/** Fragment binnen het nummer houden, start < eind, minimaal MIN_FRAGMENT. */
export function clampFragment(f, duration) {
  let start = Math.max(0, Math.min(f.start, duration - MIN_FRAGMENT))
  let end = Math.min(duration, Math.max(f.end, start + MIN_FRAGMENT))
  return { start: round2(start), end: round2(end) }
}

// ───────────────────────── Back-up ─────────────────────────
// Eén bestand: 'JBXQ' + uint32 headerlengte + JSON-header + aaneengeschakelde bestanden.
const MAGIC = 'JBXQ'

/** @param blobs Map id → { blob, name, type, kind: 'file'|'cover' } */
export function encodeBackup(quiz, blobs) {
  let offset = 0
  const entries = []
  const parts = []
  for (const [id, b] of blobs) {
    entries.push({ id, kind: b.kind, name: b.name ?? '', type: b.type ?? b.blob.type ?? '', size: b.blob.size, offset })
    parts.push(b.blob)
    offset += b.blob.size
  }
  const header = new TextEncoder().encode(JSON.stringify({ format: 'jukebox-backup', version: 1, created: new Date().toISOString(), quiz, entries }))
  const len = new Uint8Array(4)
  new DataView(len.buffer).setUint32(0, header.length, true)
  return new Blob([MAGIC, len, header, ...parts], { type: 'application/octet-stream' })
}

export async function decodeBackup(blob) {
  const head = new Uint8Array(await blob.slice(0, 8).arrayBuffer())
  if (new TextDecoder().decode(head.slice(0, 4)) !== MAGIC) throw new Error('Dit is geen Jukebox-back-up')
  const hlen = new DataView(head.buffer).getUint32(4, true)
  const header = JSON.parse(new TextDecoder().decode(await blob.slice(8, 8 + hlen).arrayBuffer()))
  if (header.format !== 'jukebox-backup' || !header.quiz?.songs) throw new Error('Onbekend back-upformaat')
  const base = 8 + hlen
  const blobs = new Map()
  for (const e of header.entries) {
    const part = blob.slice(base + e.offset, base + e.offset + e.size, e.type)
    if (part.size !== e.size) throw new Error(`Back-up is onvolledig (${e.name || e.id})`)
    blobs.set(e.id, { blob: part, name: e.name, type: e.type, kind: e.kind })
  }
  return { quiz: header.quiz, blobs, created: header.created }
}

// ───────────────────────── Naar het spel ─────────────────────────
const LABEL_COLORS = ['#5e0f1b', '#0f2a4a', '#173a29', '#4a3010', '#2d1440', '#5a1a0e', '#0d3a3a', '#4a1020', '#23324f', '#402515', '#3d0d2c', '#10303f', '#3b2b0b', '#2a1038', '#11331f']

/** Nummers in het formaat van de spelregels (id = speelvolgorde). */
export function toGameSongs(quiz) {
  return quiz.songs.map((s, i) => ({
    id: i,
    uid: s.id,
    artist: s.artist.trim(),
    title: s.title.trim(),
    year: +s.year,
    color: LABEL_COLORS[i % LABEL_COLORS.length],
    seed: 2000 + i * 97,
    fileId: s.fileId,
    coverId: s.coverId,
    quiz: s.quiz,
    reveal: s.reveal,
  }))
}
