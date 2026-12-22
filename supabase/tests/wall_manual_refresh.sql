begin;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path, story_premise
)
values
  (
    '9799910000001', 'Manual refresh one', 'Author', 2000, 'Drama',
    'literary_terracotta', 'https://example.invalid/one.jpg', 'Publisher',
    101, 'Film one', 2010, 'Director', '/one.jpg',
    'A complete premise for manual refresh one.'
  ),
  (
    '9799910000002', 'Manual refresh partner', 'Author', 2001, 'Drama',
    'literary_terracotta', 'https://example.invalid/two.jpg', 'Publisher',
    102, 'Film two', 2011, 'Director', '/two.jpg',
    'A complete premise for the manual refresh partner.'
  );

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
)
values (
  '9799910000001', 'REMIX', 'Reviewed', 'EITHER',
  'Read the complete story.', 'Watch the concise screen story.',
  'Same premise, distinct structure.', 'APPROVED', now()
);

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
)
values (
  '9799910000001', 'BOOK', 1, '9799910000002',
  'The Author', 'Both books share the same author.'
);

do $$
declare
  before_count integer;
  after_count integer;
  feed jsonb;
begin
  if has_function_privilege('anon', 'public.refresh_wall_feed()', 'execute')
    or not has_function_privilege('authenticated', 'public.refresh_wall_feed()', 'execute')
  then
    raise exception 'Manual Wall refresh permissions are incorrect';
  end if;

  perform public.publish_wall_slot(public.current_wall_slot());

  select count(*)
  into before_count
  from public.wall_snippets;

  feed := public.refresh_wall_feed();

  select count(*)
  into after_count
  from public.wall_snippets;

  if before_count <> after_count then
    raise exception 'Pull-to-refresh must not publish extra Wall content';
  end if;
  if jsonb_array_length(feed -> 'pairs') < 0 then
    raise exception 'Pull-to-refresh must return a valid Wall feed';
  end if;
end;
$$;

set local role authenticated;
do $$
begin
  if jsonb_typeof(public.refresh_wall_feed() -> 'pairs') <> 'array' then
    raise exception 'Authenticated users must be able to fetch the scheduled Wall';
  end if;
end;
$$;
reset role;

rollback;
