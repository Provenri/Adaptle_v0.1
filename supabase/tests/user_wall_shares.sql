begin;

insert into public.catalog_items (
  isbn13,
  book_title,
  author,
  publication_year,
  genre,
  cover_theme,
  book_cover_url,
  book_cover_publisher,
  tmdb_id,
  movie_title,
  release_year,
  director,
  movie_poster_path,
  story_premise
)
values (
  '9799990000001',
  'Shared Wall book',
  'Wall author',
  2001,
  'Drama',
  'literary_terracotta',
  'https://example.invalid/shared-wall-book.jpg',
  'Wall publisher',
  999991,
  'Shared Wall movie',
  2002,
  'Wall director',
  '/shared-wall-movie.jpg',
  'A complete premise for the shared pair.'
);

insert into auth.users (id)
values
  ('00000000-0000-4000-8000-000000000041'),
  ('00000000-0000-4000-8000-000000000042'),
  ('00000000-0000-4000-8000-000000000043');

insert into public.user_library (user_id, isbn13)
values
  ('00000000-0000-4000-8000-000000000041', '9799990000001'),
  ('00000000-0000-4000-8000-000000000042', '9799990000001');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000041', true);

do $$
declare
  first_share jsonb;
  second_share jsonb;
begin
  if has_table_privilege('authenticated', 'public.user_wall_shares', 'SELECT')
    or has_table_privilege('authenticated', 'public.user_wall_shares', 'INSERT')
    or not has_function_privilege('authenticated', 'public.share_wall_pair(text,text)', 'EXECUTE')
    or has_function_privilege('anon', 'public.share_wall_pair(text,text)', 'EXECUTE')
  then
    raise exception 'Wall share permissions are incorrect';
  end if;

  first_share := public.share_wall_pair('9799990000001', 'Watson 314');
  second_share := public.share_wall_pair('9799990000001', 'Watson 314');
  if (first_share ->> 'alreadyShared')::boolean
    or not (second_share ->> 'alreadyShared')::boolean
    or first_share ->> 'shareId' <> second_share ->> 'shareId'
  then
    raise exception 'A guest must share each pair only once';
  end if;
  if public.share_wall_pair('9799990000001', 'New Alias')->>'sharedAlias' <> 'Watson 314' then
    raise exception 'Existing shares must retain their alias snapshot';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000042', true);

do $$
declare
  feed jsonb;
  user_pairs int;
begin
  perform public.share_wall_pair('9799990000001', 'Darcy 271');
  feed := public.get_wall_feed();
  select count(*)
  into user_pairs
  from jsonb_array_elements(feed -> 'pairs') as pair
  where pair ->> 'source' = 'USER'
    and pair -> 'book' ->> 'isbn13' = '9799990000001';

  if user_pairs <> 2 then
    raise exception 'Another guest must be able to share an already shared pair';
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(feed -> 'pairs') as pair
    where pair ->> 'source' = 'USER'
      and pair ->> 'sharedByAlias' = 'Darcy 271'
      and pair -> 'book' ->> 'movieTitle' = 'Shared Wall movie'
      and jsonb_array_length(pair -> 'snippets') = 0
  ) then
    raise exception 'User shares must expose alias and catalogue snapshots';
  end if;
end;
$$;

reset role;

do $$
begin
  if (select count(*) from public.user_wall_shares where isbn13 = '9799990000001') <> 2 then
    raise exception 'Wall shares must be unique per guest and ISBN';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000043', true);

do $$
declare
  rejected boolean := false;
begin
  begin
    perform public.share_wall_pair('9799990000001', 'Poe 303');
  exception when others then
    rejected := true;
  end;
  if not rejected then
    raise exception 'A pair must be saved before it can be shared';
  end if;
end;
$$;

reset role;

rollback;
