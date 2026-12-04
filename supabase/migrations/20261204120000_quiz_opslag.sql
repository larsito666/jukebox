-- Privéopslag van de voorbereide quiz: muziekbestanden, hoezen en instellingen (volgorde,
-- gegevens, fragmenten), zodat de organisator op elk toestel na inloggen dezelfde quiz heeft.
--
-- Bucket 'jukebox-quiz' is privé (geen openbare links). Alles staat onder een map met het
-- user-id van de organisator: <user-id>/quiz.json, <user-id>/files/<id>, <user-id>/covers/<id>.
-- Alleen een organisator (public.is_organizer(): e-mailaccount in public.organizers, nooit een
-- anoniem teamaccount) komt bij zijn eigen map. Teams en niet-ingelogde bezoekers zien niets.

insert into storage.buckets (id, name, public, file_size_limit)
values ('jukebox-quiz', 'jukebox-quiz', false, 52428800) -- 50 MB per bestand (limiet gratis abonnement)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "organisator leest eigen quizopslag" on storage.objects
  for select to authenticated
  using (bucket_id = 'jukebox-quiz' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_organizer()));

create policy "organisator plaatst eigen quizopslag" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'jukebox-quiz' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_organizer()));

create policy "organisator vervangt eigen quizopslag" on storage.objects
  for update to authenticated
  using (bucket_id = 'jukebox-quiz' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_organizer()))
  with check (bucket_id = 'jukebox-quiz' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_organizer()));

create policy "organisator verwijdert eigen quizopslag" on storage.objects
  for delete to authenticated
  using (bucket_id = 'jukebox-quiz' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_organizer()));
