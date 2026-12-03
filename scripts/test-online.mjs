// Controle van het echte Supabase-project vanaf deze computer (alleen de publishable key):
// klopt de migratie, zijn de toegangsregels actief en werkt realtime?
//   node scripts/test-online.mjs
// Gebruikt twee anonieme "test-telefoons"; raakt het organisatoraccount en echte sessies niet.
import { createClient } from '@supabase/supabase-js'

const URL_ = process.env.VITE_SUPABASE_URL || 'https://tfcxdpygntrpsdgxptsn.supabase.co'
const KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_iRbcouI2xFTniY5dfpW3Eg_xbTGwUao'
const mk = () => createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } })

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'OK  ' : 'FOUT'} ${name}${detail ? ` – ${detail}` : ''}`)
  if (!ok) failed++
}

// Niet ingelogd: niets
const anon = mk()
const r0 = await anon.from('sessions').select('id').limit(1)
check('niet ingelogd: sessies onleesbaar', !!r0.error || (r0.data ?? []).length === 0, r0.error?.message ?? `${r0.data?.length} rijen`)
const r0b = await anon.rpc('join_info', { p_code: 'ZZZZ' })
check('niet ingelogd: join_info geweigerd', !!r0b.error, r0b.error?.message)

// Anonieme telefoon
const phone = mk()
const s1 = await phone.auth.signInAnonymously()
check('anonieme login (teams)', !s1.error, s1.error?.message)

const t = await phone.rpc('server_now')
check('servertijd', !t.error && Math.abs(Number(t.data) - Date.now()) < 60000, t.error?.message ?? `verschil ${Number(t.data) - Date.now()} ms`)

const j = await phone.rpc('join_info', { p_code: 'ZZZZ' })
check('join_info (migratie aanwezig)', !j.error && j.data === null, j.error?.message ?? JSON.stringify(j.data))

const ins = await phone.from('sessions').insert({ code: 'TEST', teams: ['x'] })
check('telefoon kan geen sessie maken', !!ins.error, ins.error?.message)

const org = await phone.rpc('is_organizer')
check('telefoon is geen organisator', !org.error && org.data === false, org.error?.message ?? String(org.data))

for (const table of ['sessions', 'members', 'team_views', 'covers', 'actions', 'organizers']) {
  const r = await phone.from(table).select('*').limit(5)
  check(`telefoon leest niets uit ${table}`, !r.error && r.data.length === 0, r.error?.message ?? `${r.data.length} rijen`)
}

const act = await phone.from('actions').insert({ session_id: '00000000-0000-4000-8000-000000000000', team: 0, epoch: 'test-epoch', seq: 1, action: { type: 'submit' } })
check('actie zonder teamclaim geweigerd', !!act.error, act.error?.message)

const claim = await phone.rpc('claim_team', { p_code: 'ZZZZ', p_team: 0 })
check('claim op onbekende sessie geweigerd', !!claim.error && /sessie_onbekend/.test(claim.error.message), claim.error?.message)

// Realtime: inschrijven op wijzigingen (RLS bepaalt wat er binnenkomt) en presence
const status = await new Promise((resolve) => {
  const ch = phone
    .channel('jukebox:test-verbinding', { config: { presence: { key: 'test' } } })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'team_views', filter: 'session_id=eq.00000000-0000-4000-8000-000000000000' }, () => {})
    .subscribe(async (st, err) => {
      if (st === 'SUBSCRIBED') {
        const tr = await ch.track({ role: 'test' })
        resolve(`SUBSCRIBED, presence ${tr}`)
        phone.removeChannel(ch)
      } else if (st !== 'CLOSED') resolve(`${st}${err ? ` ${err.message}` : ''}`)
    })
  setTimeout(() => resolve('timeout'), 15000)
})
check('realtime (postgres_changes + presence)', status.startsWith('SUBSCRIBED') && status.endsWith('ok'), status)

await phone.auth.signOut()
console.log(failed ? `\n${failed} controle(s) mislukt` : '\nAlles in orde: het online project is klaar voor gebruik.')
process.exit(failed ? 1 : 0)
