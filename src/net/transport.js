// Transportlaag voor multiplayer: Supabase (database + Realtime). Alleen src/net/ kent Supabase;
// de spellogica (rules.js, views.js) en de schermen weten niet hoe berichten reizen.
//
// Het Jukebox-project. Beide waarden zijn openbaar bedoeld (ze staan in elke browser): de
// beveiliging zit in de database (RLS, zie supabase/migrations). NOOIT de secret/service_role
// key in de code. Overschrijven kan met VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY.
import { createClient } from '@supabase/supabase-js'

const PROJECT = {
  url: 'https://tfcxdpygntrpsdgxptsn.supabase.co',
  key: 'sb_publishable_iRbcouI2xFTniY5dfpW3Eg_xbTGwUao',
}
const URL_ = import.meta.env.VITE_SUPABASE_URL || PROJECT.url
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || PROJECT.key

/** Is de online-verbinding ingesteld? */
export const configured = !!(URL_ && KEY)

// Organisatie en team gebruiken elk een eigen login (eigen opslagsleutel), zodat een ingelogde
// organisator en een teamtabblad in dezelfde browser elkaar niet in de weg zitten.
const clients = {}
export function client(role) {
  if (!configured) return null
  clients[role] ??= createClient(URL_, KEY, {
    auth: { storageKey: `jukebox-auth-${role}`, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 30 } },
  })
  return clients[role]
}

// ───── Gedeelde klok (servertijd van Supabase), voor gelijklopende animaties ─────
let offset = 0
let best = Infinity
/** Schat het verschil tussen deze klok en de server (meerdere metingen, kortste rondreis telt). */
export async function syncClock(sb, rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    try {
      const t0 = Date.now()
      const { data, error } = await sb.rpc('server_now')
      const t1 = Date.now()
      if (error || data == null) continue
      if (t1 - t0 < best) {
        best = t1 - t0
        offset = Number(data) - (t0 + t1) / 2
      }
    } catch {
      /* geen verbinding: vorige schatting blijft */
    }
  }
}
/** Huidige servertijd in ms. */
export const serverNow = () => Date.now() + offset

/** Wordt aangeroepen als het toestel terug is (scherm weer aan, netwerk terug). */
export function onWake(fn) {
  const vis = () => document.visibilityState === 'visible' && fn()
  document.addEventListener('visibilitychange', vis)
  window.addEventListener('online', fn)
  window.addEventListener('pageshow', fn)
  return () => {
    document.removeEventListener('visibilitychange', vis)
    window.removeEventListener('online', fn)
    window.removeEventListener('pageshow', fn)
  }
}

export const newId = () =>
  crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`
