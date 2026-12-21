begin;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path
)
values
  (
    '9799910000001', 'Manual refresh one', 'Author', 2000, 'Drama',
    'literary_terracotta', 'https://example.invalid/one.jpg', 'Publisher',
    101, 'Film one', 2010, 'Director', '/one.jpg'
  ),
  (
    '9799910000002', 'Manual refresh two', 'Author', 2001, 'Drama',
    'literary_terracotta', 'https://example.invalid/two.jpg', 'Publisher',
    102, 'Film two', 2011, 'Director', '/two.jpg'
  ),
  (
    '9799910000003', 'Manual refresh three', 'Author', 2002, 'Drama',
    'literary_terracotta', 'https://example.invalid/three.jpg', 'Publisher',
    103, 'Film three', 2012, 'Director', '/three.jpg'
  );

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
)
select
  isbn13, 'REMIX', 'Reviewed', 'EITHER',
  'Read the complete story.', 'Watch the concise screen story.',
  'Same premise, distinct structure.', 'APPROVED', now()
from public.catalog_items
where isbn13 like '979991%';

do $$
declare
  first_feed jsonb;
  second_feed jsonb;
begin
  if has_function_privilege('anon', 'public.refresh_wall_feed()', 'execute')
    or not has_function_privilege('authenticated', 'public.refresh_wall_feed()', 'execute')
  then
    raise exception 'Manual Wall refresh permissions are incorrect';
  end if;

  first_feed := public.refresh_wall_feed();
  second_feed := public.refresh_wall_feed();

  if jsonb_array_length(first_feed -> 'pairs') < 1
    or jsonb_array_length(second_feed -> 'pairs') < 3
  then
    raise exception 'Each manual refresh must add a previously unseen pair while available';
  end if;
  if second_feed -> 'pairs' -> 0 -> 'book' ->> 'isbn13'
      = first_feed -> 'pairs' -> 0 -> 'book' ->> 'isbn13'
  then
    raise exception 'The newest manual refresh must move a new pair to the top';
  end if;
  if (
    select count(*)
    from public.wall_snippets
    where publication_kind = 'MANUAL'
      and isbn13 like '979991%'
  ) <> 2 then
    raise exception 'Manual refresh rows must be persisted independently of scheduled slots';
  end if;
end;
$$;

set local role authenticated;
do $$
begin
  if jsonb_array_length(public.refresh_wall_feed() -> 'pairs') < 2 then
    raise exception 'Authenticated users must be able to pull-refresh the Wall';
  end if;
end;
$$;
reset role;

rollback;
