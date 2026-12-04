-- Teams kiezen zelf hun naam (in de wachtkamer). De telefoon stuurt daarvoor een actie van het
-- type 'name'; de organisatie controleert die met teamAction (alleen in de wachtkamer, niet leeg,
-- max. 24 tekens, niet gelijk aan een ander team) en zet de naam in de sessie.
-- Verder blijft alles gelijk: alleen namens het eigen team, max. 2 kB, rem op het aantal acties.
alter table public.actions drop constraint if exists actions_action_check;
alter table public.actions add constraint actions_action_check check (
  jsonb_typeof(action) = 'object'
  and pg_column_size(action) < 2048
  and action ->> 'type' in ('draft', 'submit', 'place', 'name')
);
