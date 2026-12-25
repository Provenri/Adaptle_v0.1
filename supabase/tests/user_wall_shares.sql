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
  '9799990000001', 'Shared Wall book', 'Wall author', 2001, 'Drama',
  'literary_terracotta', 'https://example.invalid/shared-wall-book.jpg', 'Wall publisher',
  999991, 'Shared Wall movie', 2002, 'Wall director', '/shared-wall-movie.jpg',
  'A complete premise for the shared pair.'
), (
  '9799990000002', 'Shared Wall partner', 'Partner author', 1998, 'Drama',
  'scifi_teal', 'https://example.invalid/shared-wall-partner.jpg', 'Partner publisher',
  999992, 'Shared Wall partner movie', 1999, 'Partner director',
  '/shared-wall-partner-movie.jpg', 'A complete premise for the shared partner.'
);

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if, watch_first_if,
  one_line_verdict, editorial_status, reviewed_at
)
values (
  '9799990000001', 'REMIX', 'Different paths', 'EITHER', 'Read for the interior story.',
  'Watch for the visual treatment.', 'The same premise becomes a different journey.',
  'APPROVED', now()
);

insert into public.adaptation_differences (
  isbn13, category, detail, position, editorial_status, reviewed_at
)
values (
  '9799990000001', 'CHARACTER', 'The film combines two characters.', 1, 'APPROVED', now()
);

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
)
values (
  '9799990000001', 'MOVIE', 1, '9799990000002', 'The Director',
  'The films share an inventive visual language.'
);

insert into public.wall_snippets (
  slot_start, isbn13, snippet_type, snippet_body, connection_category,
  connection_mode, pair_snapshot, partner_snapshot, published_at
)
select
  case candidate.snippet_type
    when 'WHY_READ' then timestamptz '2000-01-01 00:00:00+00'
    else timestamptz '2000-01-01 00:30:00+00'
  end,
  candidate.isbn13,
  candidate.snippet_type,
  candidate.snippet_body,
  candidate.connection_category,
  candidate.connection_mode,
  candidate.pair_snapshot,
  candidate.partner_snapshot,
  timestamptz '2000-01-01 00:00:00+00'
from public.wall_snippet_candidates() as candidate
where candidate.isbn13 = '9799990000001'
  and candidate.snippet_type in ('WHY_READ', 'COMMON_THREAD');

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
  where pair -> 'book' ->> 'isbn13' = '9799990000001';

  if user_pairs <> 1 then
    raise exception 'Editorial and user activity must render one canonical pair card';
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(feed -> 'pairs') as pair
    where pair ->> 'source' = 'ADAPTLE'
      and pair -> 'sharedByAliases' ? 'Darcy 271'
      and pair -> 'sharedByAliases' ? 'Watson 314'
      and pair -> 'book' ->> 'movieTitle' = 'Shared Wall movie'
      and jsonb_array_length(pair -> 'snippets') = 2
  ) then
    raise exception 'Canonical cards must aggregate aliases and use the published snippet set';
  end if;
  if not exists (
    select 1
    from jsonb_array_elements(feed -> 'pairs') as pair
    cross join lateral jsonb_array_elements(pair -> 'snippets') as snippet
    where pair ->> 'source' = 'ADAPTLE'
      and pair -> 'sharedByAliases' ? 'Darcy 271'
      and snippet ->> 'type' = 'COMMON_THREAD'
      and snippet -> 'partner' ->> 'isbn13' = '9799990000002'
  ) then
    raise exception 'User shares must include reviewed Common Threads';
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
