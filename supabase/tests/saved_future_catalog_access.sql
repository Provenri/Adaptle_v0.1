begin;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title, release_year,
  director, setting_hint, character_hint, premise_short, premise_decoys, premise_keywords,
  scheduled_date
) values
  ('9799000000011', 'Saved future book', 'Test author', 'scifi_teal', 42, 'Film', 2020,
   'Director', 'Setting', 'Characters', 'Original premise',
   array['Different premise', 'Another premise'], array['One', 'Two'],
   public.current_puzzle_date() + 10),
  ('9799000000012', 'Unsaved future book', 'Test author', 'scifi_teal', 43, 'Other film', 2020,
   'Director', 'Setting', 'Characters', 'Other original premise',
   array['Different premise', 'Another premise'], array['One', 'Two'],
   public.current_puzzle_date() + 10);

insert into auth.users (id) values
  ('99999999-0000-0000-0000-000000000011'),
  ('99999999-0000-0000-0000-000000000012');
insert into public.user_library (user_id, isbn13) values
  ('99999999-0000-0000-0000-000000000011', '9799000000011');

set local role authenticated;
select set_config('request.jwt.claim.sub', '99999999-0000-0000-0000-000000000011', true);
do $$
begin
  if not exists (
    select 1 from public.catalog_items
    where isbn13 = '9799000000011' and premise_short = 'Original premise'
  ) then
    raise exception 'Owner cannot read saved future practice data';
  end if;
  if exists (select 1 from public.catalog_items where isbn13 = '9799000000012') then
    raise exception 'Unsaved future item is visible';
  end if;
  if exists (select 1 from public.discoverable_adaptations where isbn13 = '9799000000011')
    or exists (select 1 from public.get_popular_books(null, 20) where isbn13 = '9799000000011')
  then
    raise exception 'Saved future item was exposed through discovery';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '99999999-0000-0000-0000-000000000012', true);
do $$
begin
  if exists (select 1 from public.catalog_items where isbn13 = '9799000000011') then
    raise exception 'Another user can read a saved future item';
  end if;
end $$;

insert into public.user_library (user_id, isbn13)
values ('99999999-0000-0000-0000-000000000012', '9799000000011')
on conflict (user_id, isbn13) do nothing;
insert into public.user_library (user_id, isbn13)
values ('99999999-0000-0000-0000-000000000012', '9799000000011')
on conflict (user_id, isbn13) do nothing;
do $$
begin
  if not exists (select 1 from public.catalog_items where isbn13 = '9799000000011') then
    raise exception 'Restoring a locally saved item did not grant practice access';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '99999999-0000-0000-0000-000000000011', true);
delete from public.user_library where isbn13 = '9799000000011';
do $$
begin
  if exists (select 1 from public.catalog_items where isbn13 = '9799000000011') then
    raise exception 'Future item remains accessible after removal from the shelf';
  end if;
end $$;

rollback;
