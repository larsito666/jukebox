// Test van de privéopslag voor de quiz (bucket + RLS op storage.objects) op een echte
// Postgres-engine (PGlite). Het storage-schema van Supabase wordt nagebootst zoals Supabase het
// inricht: RLS aan, en anon/authenticated hebben tabelrechten (de policies bepalen de toegang).
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'

const read = (f) => readFileSync(new URL(`./migrations/${f}`, import.meta.url), 'utf8')
const ONLINE = read('20261203120000_jukebox_online.sql').replace(/alter publication supabase_realtime add table ([^;]+);/, '')
const OPSLAG = read('20261204120000_quiz_opslag.sql')

const STUB = `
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

  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text not null, owner uuid default auth.uid(), unique (bucket_id, name));
  create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
    declare _parts text[];
    begin
      select string_to_array(name, '/') into _parts;
      return _parts[1:array_length(_parts, 1) - 1];
    end $$;
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
  grant execute on all functions in schema storage to anon, authenticated;
`

const U = {
  host: '00000000-0000-4000-8000-000000000001', // organisator
  other: '00000000-0000-4000-8000-000000000003', // tweede organisator
  stranger: '00000000-0000-4000-8000-000000000002', // e-mailaccount, geen organisator
  team: '00000000-0000-4000-8000-00000000000a', // telefoon (anoniem)
}
const ANON = new Set([U.team])

let db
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
const put = (who, name) => as(who, (q) => q(`insert into storage.objects (bucket_id, name) values ('jukebox-quiz', $1) returning name`, [name]))
const names = (who) => as(who, (q) => q(`select name from storage.objects where bucket_id = 'jukebox-quiz' order by name`)).then((r) => r.map((x) => x.name))
const fails = (p) => expect(p).rejects.toThrow(/row-level security|permission denied/)

beforeAll(async () => {
  db = new PGlite()
  await db.exec(STUB)
  await db.exec(ONLINE)
  await db.exec(OPSLAG)
  for (const [k, id] of Object.entries(U)) await db.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)', [id, ANON.has(id) ? null : `${k}@voorbeeld.nl`, ANON.has(id)])
  await db.query('insert into public.organizers (user_id) values ($1), ($2)', [U.host, U.other])
  await db.exec(OPSLAG.replace(/create policy[\s\S]*$/, '')) // opnieuw uitvoeren mag (bucket bestaat al)
}, 60000)

describe('privéopslag van de quiz', () => {
  it('de bucket is privé met een limiet van 50 MB per bestand', async () => {
    const [b] = (await db.query(`select public, file_size_limit from storage.buckets where id = 'jukebox-quiz'`)).rows
    expect(b.public).toBe(false)
    expect(Number(b.file_size_limit)).toBe(52428800)
  })

  it('de organisator schrijft en leest alleen in zijn eigen map', async () => {
    await put(U.host, `${U.host}/quiz.json`)
    await put(U.host, `${U.host}/files/abc`)
    await put(U.host, `${U.host}/covers/def`)
    expect(await names(U.host)).toEqual([`${U.host}/covers/def`, `${U.host}/files/abc`, `${U.host}/quiz.json`])
    await fails(put(U.host, `${U.other}/files/x`))
    await fails(put(U.host, `quiz.json`)) // niet buiten de eigen map
  })

  it('teams, andere accounts en niet-ingelogde bezoekers zien en wijzigen niets', async () => {
    for (const who of [U.team, U.stranger, U.other, null]) {
      expect(await names(who)).toEqual([])
      expect(await as(who, (q) => q(`update storage.objects set name = name || 'x' where bucket_id = 'jukebox-quiz' returning name`))).toEqual([])
      expect(await as(who, (q) => q(`delete from storage.objects where bucket_id = 'jukebox-quiz' returning name`))).toEqual([])
    }
    await fails(put(U.team, `${U.team}/files/x`)) // ook niet in een eigen map: geen organisator
    await fails(put(U.stranger, `${U.stranger}/files/x`))
    await fails(put(null, `${U.host}/files/x`))
    expect(await names(U.host)).toHaveLength(3)
  })

  it('de organisator kan eigen bestanden vervangen en verwijderen', async () => {
    expect(await as(U.host, (q) => q(`update storage.objects set name = $1 where name = $2 returning name`, [`${U.host}/files/abc2`, `${U.host}/files/abc`]))).toHaveLength(1)
    await fails(as(U.host, (q) => q(`update storage.objects set name = $1 where name = $2`, [`${U.other}/files/abc`, `${U.host}/files/abc2`])))
    expect(await as(U.host, (q) => q(`delete from storage.objects where name = $1 returning name`, [`${U.host}/covers/def`]))).toHaveLength(1)
  })
})
