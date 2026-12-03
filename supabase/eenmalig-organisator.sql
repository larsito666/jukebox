-- Eenmalig, ná de migratie: maak het (enige) e-mailaccount van dit project organisator.
-- Anonieme teamaccounts tellen niet mee. Stopt met een melding als er niet precies één
-- e-mailaccount is; voeg dan gericht toe met:
--   insert into public.organizers (user_id) select id from auth.users where email = '...';
do $$
declare
  n integer;
begin
  select count(*) into n from auth.users where coalesce(is_anonymous, false) = false;
  if n <> 1 then
    raise exception 'Verwacht precies één e-mailaccount, gevonden: %', n;
  end if;
  insert into public.organizers (user_id)
  select id from auth.users where coalesce(is_anonymous, false) = false
  on conflict (user_id) do nothing;
end
$$;

-- Controle: hier hoort jouw e-mailadres te staan
select u.email as organisator from public.organizers o join auth.users u on u.id = o.user_id;
