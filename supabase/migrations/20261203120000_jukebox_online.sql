-- Jukebox online: spelsessies, exclusieve teamclaims, per team gefilterde weergaven en teamacties.
--
-- Uitgangspunt: de organisatiecomputer is leidend. Zij heeft als enige de muziek, de fragmenten
-- en de volledige quiz (artiesten, titels, jaartallen) en past de spelregels toe. Hier komt
-- uitsluitend wat een team al mag zien (team_views, covers) en wat een team instuurt (actions).
-- Toekomstige antwoorden staan dus nergens in de database en kunnen niet uitlekken.
--
-- Rollen:
--   organisatie = ingelogde gebruiker (e-mail) die in public.organizers staat
--   team        = anonieme gebruiker (Supabase anonymous sign-in) met een claim in public.members

-- ───────────────────────── Organisatoren ─────────────────────────
create table public.organizers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
comment on table public.organizers is 'Wie spelsessies mag aanmaken. Alleen te vullen via de SQL Editor.';

create or replace function public.is_organizer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     and exists (select 1 from public.organizers o where o.user_id = auth.uid())
$$;

-- ───────────────────────── Sessies ─────────────────────────
create or replace function public.valid_team_names(t jsonb)
returns boolean
language sql immutable set search_path = ''
as $$
  select jsonb_typeof(t) = 'array'
     and jsonb_array_length(t) between 1 and 4
     and not exists (
       select 1 from jsonb_array_elements(t) e
       where jsonb_typeof(e) <> 'string' or length(e #>> '{}') not between 1 and 40
     )
$$;

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{4,8}$'),
  host_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  teams jsonb not null check (public.valid_team_names(teams)),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sessions_host_idx on public.sessions (host_id);

create or replace function public.is_host(p_session uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.sessions s where s.id = p_session and s.host_id = auth.uid())
$$;

-- ───────────────────────── Teamclaims (één toestel per team) ─────────────────────────
create table public.members (
  session_id uuid not null references public.sessions (id) on delete cascade,
  team smallint not null check (team between 0 and 3),
  user_id uuid not null references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  primary key (session_id, team), -- exclusief: één toestel per team
  unique (session_id, user_id)    -- een toestel speelt voor één team
);

create or replace function public.is_member(p_session uuid, p_team integer)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.session_id = p_session and m.team = p_team and m.user_id = auth.uid()
  )
$$;

create or replace function public.in_session(p_session uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.members m where m.session_id = p_session and m.user_id = auth.uid())
$$;

-- Minder teams ingesteld: claims van vervallen teams opruimen
create or replace function public.sessions_touch()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.updated_at := now();
  delete from public.members m where m.session_id = new.id and m.team >= jsonb_array_length(new.teams);
  delete from public.team_views v where v.session_id = new.id and v.team >= jsonb_array_length(new.teams);
  return new;
end
$$;

-- ───────────────────────── Per team gefilterde weergave ─────────────────────────
-- Geschreven door de organisatie (teamView uit src/game/views.js), alleen leesbaar voor het eigen team.
create table public.team_views (
  session_id uuid not null references public.sessions (id) on delete cascade,
  team smallint not null check (team between 0 and 3),
  rev bigint not null check (rev >= 0),
  view jsonb not null check (jsonb_typeof(view) = 'object' and pg_column_size(view) < 262144),
  updated_at timestamptz not null default now(), -- servertijd: gedeelde klok voor animaties
  primary key (session_id, team)
);

create or replace function public.team_views_touch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- ───────────────────────── Hoezen (pas na onthulling) ─────────────────────────
create table public.covers (
  session_id uuid not null references public.sessions (id) on delete cascade,
  song smallint not null check (song between 0 and 14),
  data text not null check (data like 'data:image/%' and length(data) < 200000),
  primary key (session_id, song)
);

-- ───────────────────────── Acties van teams ─────────────────────────
-- Alleen namens het eigen (geclaimde) team. (user, epoch, seq) is uniek: een actie die na
-- herverbinden opnieuw wordt verstuurd, telt maar één keer. De organisatie controleert elke
-- actie nog met teamAction (juiste moment, huidig nummer, niet al ingeleverd/vergrendeld).
create table public.actions (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.sessions (id) on delete cascade,
  team smallint not null check (team between 0 and 3),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  epoch text not null check (epoch ~ '^[A-Za-z0-9-]{6,64}$'),
  seq integer not null check (seq between 1 and 1000000),
  action jsonb not null check (
    jsonb_typeof(action) = 'object'
    and pg_column_size(action) < 2048
    and action ->> 'type' in ('draft', 'submit', 'place')
  ),
  created_at timestamptz not null default now(),
  unique (session_id, user_id, epoch, seq)
);
create index actions_session_idx on public.actions (session_id, id);
create index actions_user_time_idx on public.actions (user_id, created_at);

-- Eenvoudige rem tegen misbruik: maximaal 120 acties per 10 seconden per toestel
create or replace function public.actions_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.sessions s where s.id = new.session_id and s.status = 'open') then
    raise exception 'sessie_gesloten' using errcode = 'P0001';
  end if;
  if (select count(*) from public.actions a
      where a.user_id = new.user_id and a.created_at > now() - interval '10 seconds') >= 120 then
    raise exception 'te_veel_acties' using errcode = 'P0001';
  end if;
  return new;
end
$$;

-- ───────────────────────── Triggers ─────────────────────────
create trigger sessions_touch before update on public.sessions
  for each row execute function public.sessions_touch();
create trigger team_views_touch before insert or update on public.team_views
  for each row execute function public.team_views_touch();
create trigger actions_guard before insert on public.actions
  for each row execute function public.actions_guard();

-- ───────────────────────── Row Level Security ─────────────────────────
alter table public.organizers enable row level security;
alter table public.sessions enable row level security;
alter table public.members enable row level security;
alter table public.team_views enable row level security;
alter table public.covers enable row level security;
alter table public.actions enable row level security;

create policy "organisator ziet eigen rol" on public.organizers
  for select to authenticated using (user_id = auth.uid());

create policy "organisatie leest eigen sessies" on public.sessions
  for select to authenticated using (host_id = auth.uid());
create policy "organisator maakt sessie" on public.sessions
  for insert to authenticated with check (host_id = auth.uid() and public.is_organizer());
create policy "organisatie wijzigt eigen sessie" on public.sessions
  for update to authenticated using (host_id = auth.uid()) with check (host_id = auth.uid());
create policy "organisatie verwijdert eigen sessie" on public.sessions
  for delete to authenticated using (host_id = auth.uid());

-- Claimen/loslaten gaat uitsluitend via claim_team/leave_team (hieronder)
create policy "eigen claim of organisatie leest" on public.members
  for select to authenticated using (user_id = auth.uid() or public.is_host(session_id));
create policy "organisatie geeft team vrij" on public.members
  for delete to authenticated using (public.is_host(session_id));

create policy "eigen team of organisatie leest weergave" on public.team_views
  for select to authenticated using (public.is_host(session_id) or public.is_member(session_id, team));
create policy "organisatie schrijft weergave" on public.team_views
  for insert to authenticated with check (public.is_host(session_id));
create policy "organisatie werkt weergave bij" on public.team_views
  for update to authenticated using (public.is_host(session_id)) with check (public.is_host(session_id));
create policy "organisatie verwijdert weergave" on public.team_views
  for delete to authenticated using (public.is_host(session_id));

create policy "deelnemers en organisatie lezen hoezen" on public.covers
  for select to authenticated using (public.is_host(session_id) or public.in_session(session_id));
create policy "organisatie plaatst hoes" on public.covers
  for insert to authenticated with check (public.is_host(session_id));
create policy "organisatie werkt hoes bij" on public.covers
  for update to authenticated using (public.is_host(session_id)) with check (public.is_host(session_id));
create policy "organisatie verwijdert hoes" on public.covers
  for delete to authenticated using (public.is_host(session_id));

create policy "team stuurt actie namens eigen team" on public.actions
  for insert to authenticated with check (user_id = auth.uid() and public.is_member(session_id, team));
create policy "organisatie en afzender lezen acties" on public.actions
  for select to authenticated using (public.is_host(session_id) or user_id = auth.uid());
create policy "organisatie ruimt acties op" on public.actions
  for delete to authenticated using (public.is_host(session_id));

-- ───────────────────────── Rechten ─────────────────────────
-- Niet-ingelogd (anon) mag niets; ingelogd (ook anoniem ingelogde teams) alleen wat hieronder
-- expliciet staat, en dan nog per rij beperkt door RLS. (Supabase geeft standaard alle rechten.)
revoke all on public.organizers, public.sessions, public.members, public.team_views, public.covers, public.actions from anon, authenticated, public;
grant select on public.organizers to authenticated;
grant select, insert, delete on public.sessions to authenticated;
grant update (teams, status) on public.sessions to authenticated; -- code en eigenaar liggen vast
grant select, delete on public.members to authenticated;
grant select, insert, update, delete on public.team_views to authenticated;
grant select, insert, update, delete on public.covers to authenticated;
grant select, insert (session_id, team, epoch, seq, action), delete on public.actions to authenticated;

-- ───────────────────────── Functies voor teams ─────────────────────────
-- Wat een (nog niet aangemeld) toestel over een sessie mag weten: teamnamen en welke bezet zijn.
create or replace function public.join_info(p_code text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.sessions;
begin
  if auth.uid() is null then raise exception 'niet_ingelogd' using errcode = 'P0001'; end if;
  select * into s from public.sessions where code = upper(p_code);
  if not found then return null; end if;
  return jsonb_build_object(
    'session_id', s.id,
    'code', s.code,
    'status', s.status,
    'teams', s.teams,
    'taken', (select coalesce(jsonb_agg(m.team order by m.team), '[]'::jsonb) from public.members m where m.session_id = s.id),
    'mine', (select m.team from public.members m where m.session_id = s.id and m.user_id = auth.uid())
  );
end
$$;

-- Team claimen. Exclusief: is het team al van een ander toestel, dan 'team_bezet'.
create or replace function public.claim_team(p_code text, p_team integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.sessions;
  holder uuid;
begin
  if auth.uid() is null then raise exception 'niet_ingelogd' using errcode = 'P0001'; end if;
  select * into s from public.sessions where code = upper(p_code) for update; -- claims per sessie na elkaar
  if not found then raise exception 'sessie_onbekend' using errcode = 'P0001'; end if;
  if s.status <> 'open' then raise exception 'sessie_gesloten' using errcode = 'P0001'; end if;
  if p_team is null or p_team < 0 or p_team >= jsonb_array_length(s.teams) then
    raise exception 'team_onbekend' using errcode = 'P0001';
  end if;
  if s.host_id = auth.uid() then raise exception 'organisatie_speelt_niet_mee' using errcode = 'P0001'; end if;
  select m.user_id into holder from public.members m where m.session_id = s.id and m.team = p_team;
  if holder is not null and holder <> auth.uid() then
    raise exception 'team_bezet' using errcode = 'P0001';
  end if;
  if holder is null then
    delete from public.members m where m.session_id = s.id and m.user_id = auth.uid(); -- van team wisselen
    insert into public.members (session_id, team, user_id) values (s.id, p_team, auth.uid());
  end if;
  return public.join_info(p_code);
end
$$;

create or replace function public.leave_team(p_code text)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.members m
  using public.sessions s
  where s.code = upper(p_code) and m.session_id = s.id and m.user_id = auth.uid()
$$;

-- Servertijd (ms) voor de gedeelde klok
create or replace function public.server_now()
returns bigint
language sql volatile set search_path = ''
as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

revoke execute on all functions in schema public from anon, public;
grant execute on function
  public.join_info(text),
  public.claim_team(text, integer),
  public.leave_team(text),
  public.server_now(),
  public.is_organizer()
to authenticated;
-- is_host/is_member/in_session/valid_team_names worden in policies en checks gebruikt
grant execute on function public.is_host(uuid), public.is_member(uuid, integer), public.in_session(uuid), public.valid_team_names(jsonb) to authenticated;

-- ───────────────────────── Realtime ─────────────────────────
-- Wijzigingen worden alleen afgeleverd aan wie de rij volgens RLS mag lezen.
alter publication supabase_realtime add table public.team_views, public.actions, public.members;
