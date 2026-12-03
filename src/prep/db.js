// Permanente lokale opslag in IndexedDB (alleen in deze browser, nooit naar een server).
//  - quiz   : de quizinstellingen (één record 'current')
//  - files  : de originele muziekbestanden als Blob (niet gedecodeerd: zuinig met geheugen)
//  - covers : albumhoezen als Blob
const DB_NAME = 'jukebox'
const VERSION = 1
let dbPromise = null

function open() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      for (const s of ['quiz', 'files', 'covers']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s)
    }
    req.onsuccess = () => {
      const db = req.result
      // Een ander tabblad wil upgraden of wissen: verbinding loslaten (bij volgend gebruik opnieuw openen)
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('De database is in een ander tabblad in gebruik'))
  })
  return dbPromise
}

function tx(store, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(store, mode)
        const s = t.objectStore(store)
        let result
        Promise.resolve(fn(s)).then((r) => (result = r))
        t.oncomplete = () => resolve(result)
        t.onerror = () => reject(t.error)
        t.onabort = () => reject(t.error ?? new Error('Opslaan afgebroken (mogelijk is de opslag vol)'))
      }),
  )
}

const req = (r) => new Promise((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))))

export const db = {
  get: (store, key) => tx(store, 'readonly', (s) => req(s.get(key))),
  put: (store, key, value) => tx(store, 'readwrite', (s) => req(s.put(value, key))),
  del: (store, key) => tx(store, 'readwrite', (s) => req(s.delete(key))),
  keys: (store) => tx(store, 'readonly', (s) => req(s.getAllKeys())),
  clear: (store) => tx(store, 'readwrite', (s) => req(s.clear())),
}

export const loadQuiz = () => db.get('quiz', 'current')
export const saveQuiz = (quiz) => db.put('quiz', 'current', { ...quiz, updated: Date.now() })
export const getFile = (id) => db.get('files', id)
export const putFile = (id, rec) => db.put('files', id, rec)
export const getCover = (id) => db.get('covers', id)
export const putCover = (id, rec) => db.put('covers', id, rec)

/** Vraag de browser om de opslag permanent te houden (niet automatisch op te ruimen). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

/** Gebruikte en beschikbare opslag (bytes), voor zover de browser dat vertelt. */
export async function storageEstimate() {
  try {
    const e = await navigator.storage?.estimate?.()
    const persisted = (await navigator.storage?.persisted?.()) ?? false
    return e ? { usage: e.usage ?? 0, quota: e.quota ?? 0, persisted } : null
  } catch {
    return null
  }
}

/** Verwijder bestanden en hoezen die door geen enkel nummer meer worden gebruikt. */
export async function pruneUnused(quiz) {
  const usedFiles = new Set(quiz.songs.map((s) => s.fileId).filter(Boolean).concat((quiz.loose ?? []).map((l) => l.fileId)))
  const usedCovers = new Set(quiz.songs.map((s) => s.coverId).filter(Boolean))
  for (const k of await db.keys('files')) if (!usedFiles.has(k)) await db.del('files', k)
  for (const k of await db.keys('covers')) if (!usedCovers.has(k)) await db.del('covers', k)
}
