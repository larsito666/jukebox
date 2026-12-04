// Test van de databasemigratie (RLS, rechten, teamclaims, acties) op een echte Postgres-engine
// (PGlite, in het geheugen). Het stukje Supabase dat ontbreekt (auth-schema, rollen, standaard-
// rechten, realtime-publicatie) wordt hieronder nagebootst zoals Supabase het inricht.
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'

const MIGRATION = readFileSync(new URL('./migrations/20261203120000_jukebox_online.sql', import.meta.url), 'utf8')
const TEAMNAAM = readFileSync(new URL('./migrations/20261204150000_teamnaam.sql', import.meta.url), 'utf8')

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, is_anonymous boolean not null default false);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  -- Dit project: "automatische API-toegang voor nieuwe tabellen" staat UIT, dus geen
  -- standaardrechten. De migratie moet zelf alle rechten geven (en werkt ook mét
  -- standaardrechten, omdat ze die eerst intrekt).
`

const U = {
  host: '00000000-0000-4000-8000-000000000001', // organisator (e-mail)
  stranger: '00000000-0000-4000-8000-000000000002', // ingelogd met e-mail, geen organisator
  a: '00000000-0000-4000-8000-00000000000a', // telefoon team A (anoniem)
  b: '00000000-0000-4000-8000-00000000000b', // telefoon team B (anoniem)
  c: '00000000-0000-4000-8000-00000000000c', // nieuwsgierige buitenstaander (anoniem)
}
const ANON = new Set([U.a, U.b, U.c])

let db
/** Voer fn uit als gebruiker `who` (null = niet ingelogd, rol anon). */
async function as(who, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`set local role ${who ? 'authenticated' : 'anon'}`)
    if (who) {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who])
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, role: 'authenticated', is_anonymous: ANON.has(who) })])
    }
    return fn((sql, params) => tx.query(sql, params).then((r) => r.rows))
  })
}
const fails = (p, re) => expect(p).rejects.toThrow(re)

let sid
beforeAll(async () => {
  db = new PGlite()
  await db.exec(SUPABASE_STUB)
  // PGlite kent geen logische replicatie: de realtime-publicatie alleen nabootsen
  const publication = /alter publication supabase_realtime add table ([^;]+);/
  expect(MIGRATION).toMatch(publication)
  await db.exec(MIGRATION.replace(publication, '-- (publicatie in test overgeslagen)'))
  await db.exec(TEAMNAAM)
  for (const [k, id] of Object.entries(U)) await db.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)', [id, ANON.has(id) ? null : `${k}@voorbeeld.nl`, ANON.has(id)])
  await db.query('insert into public.organizers (user_id) values ($1)', [U.host])
}, 60000)

describe('databasemigratie: toegang en spelregels aan de serverkant', () => {
  it('alleen een organisator kan een sessie aanmaken', async () => {
    await fails(as(null, (q) => q(`insert into sessions (code, teams) values ('ABCD', '["X"]')`)), /permission denied/)
    await fails(as(U.a, (q) => q(`insert into sessions (code, teams) values ('ABCD', '["X"]')`)), /row-level security/)
    await fails(as(U.stranger, (q) => q(`insert into sessions (code, teams) values ('ABCD', '["X"]')`)), /row-level security/)
    await fails(as(U.host, (q) => q(`insert into sessions (code, teams) values ('ABCD', '["", "B"]')`)), /check constraint/) // lege teamnaam
    await fails(as(U.host, (q) => q(`insert into sessions (code, teams) values ('AB0D', '["A"]')`)), /check constraint/) // ongeldige code
    const [s] = await as(U.host, (q) => q(`insert into sessions (code, teams) values ('VH3R', '["Lars & co", "Team 2", "Team 3"]') returning id, host_id`))
    expect(s.host_id).toBe(U.host)
    sid = s.id
  })

  it('niemand behalve de organisatie leest de sessietabel; teams krijgen alleen teamnamen via join_info', async () => {
    expect(await as(U.a, (q) => q('select * from sessions'))).toEqual([])
    await fails(as(null, (q) => q('select * from sessions')), /permission denied/)
    await fails(as(null, (q) => q(`select join_info('VH3R')`)), /permission denied/)
    const [{ join_info: info }] = await as(U.a, (q) => q(`select join_info('vh3r')`))
    expect(info).toMatchObject({ session_id: sid, code: 'VH3R', teams: ['Lars & co', 'Team 2', 'Team 3'], taken: [], mine: null })
    expect(JSON.stringify(info)).not.toContain(U.host)
    expect((await as(U.a, (q) => q(`select join_info('ZZZZ')`)))[0].join_info).toBeNull()
  })

  it('teamclaims zijn exclusief, één team per toestel, organisatie speelt niet mee', async () => {
    const claim = (who, team) => as(who, (q) => q(`select claim_team('VH3R', $1) as r`, [team])).then((r) => r[0].r)
    expect(await claim(U.a, 0)).toMatchObject({ mine: 0, taken: [0] })
    await fails(claim(U.b, 0), /team_bezet/)
    expect(await claim(U.b, 1)).toMatchObject({ mine: 1, taken: [0, 1] })
    await fails(claim(U.a, 1), /team_bezet/)
    expect(await claim(U.a, 0)).toMatchObject({ mine: 0 }) // opnieuw (na herverbinden): zelfde team
    await fails(claim(U.a, 3), /team_onbekend/)
    await fails(claim(U.host, 2), /organisatie_speelt_niet_mee/)
    // wisselen naar een vrij team geeft het oude team vrij
    expect(await claim(U.c, 2)).toMatchObject({ mine: 2 })
    await as(U.c, (q) => q(`select leave_team('VH3R')`))
    expect((await as(U.c, (q) => q(`select join_info('VH3R') as r`)))[0].r).toMatchObject({ mine: null, taken: [0, 1] })
    // claims niet rechtstreeks te schrijven of van anderen te lezen
    await fails(as(U.c, (q) => q(`insert into members (session_id, team, user_id) values ($1, 2, $2)`, [sid, U.c])), /permission denied/)
    await fails(as(U.c, (q) => q(`update members set user_id = $1 where team = 0`, [U.c])), /permission denied/)
    expect(await as(U.b, (q) => q('select team from members'))).toEqual([{ team: 1 }])
    expect((await as(U.host, (q) => q('select team from members order by team'))).map((r) => r.team)).toEqual([0, 1])
  })

  it('elk team leest alleen zijn eigen weergave; alleen de organisatie schrijft', async () => {
    await as(U.host, async (q) => {
      for (const t of [0, 1, 2]) await q(`insert into team_views (session_id, team, rev, view) values ($1, $2, 1, $3)`, [sid, t, JSON.stringify({ myTeam: t })])
    })
    expect(await as(U.a, (q) => q('select team, view from team_views'))).toEqual([{ team: 0, view: { myTeam: 0 } }])
    expect(await as(U.b, (q) => q('select team from team_views'))).toEqual([{ team: 1 }])
    expect(await as(U.c, (q) => q('select team from team_views'))).toEqual([])
    await fails(as(U.a, (q) => q(`insert into team_views (session_id, team, rev, view) values ($1, 3, 1, '{}')`, [sid])), /row-level security/)
    expect(await as(U.a, (q) => q(`update team_views set view = '{"hack":1}' where session_id = $1 returning team`, [sid]))).toEqual([])
    const [row] = await as(U.host, (q) => q(`update team_views set rev = 2 where session_id = $1 and team = 0 returning updated_at`, [sid]))
    expect(row.updated_at).toBeInstanceOf(Date) // servertijd voor de gedeelde klok
  })

  it('acties alleen namens het eigen team, zonder dubbele verwerking', async () => {
    const send = (who, team, seq, action = { type: 'submit', song: 0 }) =>
      as(who, (q) => q(`insert into actions (session_id, team, epoch, seq, action) values ($1, $2, 'epoch-1', $3, $4) returning user_id`, [sid, team, seq, JSON.stringify(action)]))
    expect((await send(U.a, 0, 1))[0].user_id).toBe(U.a)
    await fails(send(U.a, 1, 2), /row-level security/) // ander team
    await fails(send(U.c, 2, 1), /row-level security/) // geen claim
    await fails(send(U.a, 0, 1), /duplicate key/) // zelfde actie opnieuw (bijv. na herverbinden)
    await fails(send(U.a, 0, 3, { type: 'judge', song: 0 }), /check constraint/) // beoordelen mag een team niet
    await fails(send(U.a, 0, 4, { type: 'draft', value: 'x'.repeat(3000) }), /check constraint/)
    await fails(send(U.a, 0, 5, { type: 'naam', name: 'x' }), /check constraint/) // onbekend type
    await fails(send(U.a, 0, 6, { type: 'name', name: 'x'.repeat(3000) }), /check constraint/) // te groot
    await fails(
      as(U.a, (q) => q(`insert into actions (session_id, team, user_id, epoch, seq, action) values ($1, 0, $2, 'epoch-1', 9, '{"type":"submit"}')`, [sid, U.b])),
      /permission denied/,
    ) // namens een ander toestel
    await send(U.b, 1, 1)
    await send(U.b, 1, 2, { type: 'name', name: 'De Draaitafels' }) // eigen teamnaam (migratie teamnaam)
    expect((await as(U.a, (q) => q('select team from actions'))).map((r) => r.team)).toEqual([0])
    expect((await as(U.host, (q) => q('select team from actions order by id'))).map((r) => r.team)).toEqual([0, 1, 1])
    await fails(as(U.a, (q) => q(`update actions set seq = 99`)), /permission denied/)
  })

  it('hoezen alleen voor deelnemers van de sessie', async () => {
    await as(U.host, (q) => q(`insert into covers (session_id, song, data) values ($1, 0, 'data:image/jpeg;base64,AAA')`, [sid]))
    await fails(as(U.a, (q) => q(`insert into covers (session_id, song, data) values ($1, 1, 'data:image/jpeg;base64,BBB')`, [sid])), /row-level security/)
    expect(await as(U.a, (q) => q('select song from covers'))).toEqual([{ song: 0 }])
    expect(await as(U.c, (q) => q('select song from covers'))).toEqual([])
  })

  it('organisatie: code en eigenaar liggen vast; minder teams ruimt claims en weergaven op', async () => {
    await fails(as(U.host, (q) => q(`update sessions set code = 'XXXX' where id = $1`, [sid])), /permission denied/)
    await fails(as(U.host, (q) => q(`update sessions set host_id = $2 where id = $1`, [sid, U.a])), /permission denied/)
    expect(await as(U.a, (q) => q(`update sessions set status = 'closed' returning id`))).toEqual([])
    await as(U.host, (q) => q(`update sessions set teams = '["Lars & co"]' where id = $1`, [sid]))
    expect((await as(U.host, (q) => q('select team from members'))).map((r) => r.team)).toEqual([0])
    expect((await as(U.host, (q) => q('select team from team_views'))).map((r) => r.team)).toEqual([0])
    expect((await as(U.b, (q) => q(`select join_info('VH3R') as r`)))[0].r).toMatchObject({ mine: null, teams: ['Lars & co'] })
  })

  it('remt een toestel dat te veel acties stuurt', async () => {
    const draft = (seq) => as(U.a, (q) => q(`insert into actions (session_id, team, epoch, seq, action) values ($1, 0, 'epoch-2', $2, '{"type":"draft"}')`, [sid, seq]))
    let sent = 0
    let error = null
    for (let i = 1; i <= 200 && !error; i++) await draft(i).then(() => sent++, (e) => (error = e))
    expect(error?.message).toMatch(/te_veel_acties/)
    const [{ n }] = await as(U.a, (q) => q(`select count(*)::int as n from actions where user_id = auth.uid()`))
    expect(n).toBe(120) // inclusief de eerdere actie van dit toestel
    expect(sent).toBe(119)
  })

  it('gesloten sessie: geen claims of acties meer', async () => {
    await as(U.host, (q) => q(`update sessions set status = 'closed' where id = $1`, [sid]))
    await fails(as(U.b, (q) => q(`select claim_team('VH3R', 0)`)), /sessie_gesloten|team_bezet/)
    await fails(as(U.a, (q) => q(`insert into actions (session_id, team, epoch, seq, action) values ($1, 0, 'epoch-3', 1, '{"type":"submit"}')`, [sid])), /sessie_gesloten/)
  })

  it('servertijd voor de gedeelde klok', async () => {
    const [{ server_now: t }] = await as(U.a, (q) => q('select server_now()'))
    expect(Math.abs(Number(t) - Date.now())).toBeLessThan(5000)
    await fails(as(null, (q) => q('select server_now()')), /permission denied/)
  })
})

describe('eenmalig-organisator.sql', () => {
  it('maakt het enige e-mailaccount organisator en weigert bij twijfel', async () => {
    const one = new PGlite()
    await one.exec(SUPABASE_STUB)
    await one.exec(MIGRATION.replace(/alter publication supabase_realtime add table [^;]+;/, ''))
    const script = readFileSync(new URL('./eenmalig-organisator.sql', import.meta.url), 'utf8')
    await one.query(`insert into auth.users (id, email, is_anonymous) values ($1, 'org@voorbeeld.nl', false), ($2, null, true)`, [U.host, U.a])
    const res = await one.exec(script)
    expect(res.at(-1).rows).toEqual([{ organisator: 'org@voorbeeld.nl' }])
    await one.exec(script) // nogmaals uitvoeren mag
    await one.query(`insert into auth.users (id, email, is_anonymous) values ($1, 'ander@voorbeeld.nl', false)`, [U.stranger])
    await expect(one.exec(script)).rejects.toThrow(/precies één e-mailaccount/)
  })
})
