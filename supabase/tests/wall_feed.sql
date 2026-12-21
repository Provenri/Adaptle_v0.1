begin;

alter view public.find_catalogue_adaptations rename to wall_feed_test_catalogue;
create view public.find_catalogue_adaptations
  with (security_invoker = false, security_barrier = true)
as
select * from public.wall_feed_test_catalogue where isbn13 like '979987%';

revoke all on public.find_catalogue_adaptations from public, anon;
grant select on public.find_catalogue_adaptations to authenticated, service_role;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path
)
select
  '979987000000' || n,
  'Wall book ' || n,
  'Wall author ' || n,
  2000 + n,
  'Drama',
  'literary_terracotta',
  'https://example.invalid/book-' || n || '.jpg',
  'Wall publisher ' || n,
  100 + n,
  'Wall film ' || n,
  2010 + n,
  'Wall director ' || n,
  '/wall-' || n || '.jpg'
from generate_series(1, 3) as n;

insert into public.adaptation_comparisons (
  isbn13,
  archetype,
  badge_label,
  recommended_order,
  read_first_if,
  watch_first_if,
  one_line_verdict,
  editorial_status,
  reviewed_at
) values
  (
    '9799870000001',
    'REMIX',
    'Distinct stories',
    'EITHER',
    'Draft read reason',
    'Draft watch reason',
    'Draft difference',
    'DRAFT',
    null
  ),
  (
    '9799870000002',
    'FAITHFUL_CONDENSED',
    'Close adaptation',
    'BOOK_FIRST',
    'Approved read reason',
    'Approved watch reason',
    'Approved difference',
    'APPROVED',
    now()
  );

create or replace function public.current_wall_slot()
returns timestamptz
language sql
stable
as $$ select timestamptz '2099-01-01 00:00:00+00' $$;

do $$
declare
  first_feed jsonb;
  first_pair jsonb;
begin
  if has_table_privilege('authenticated', 'public.wall_snippets', 'SELECT')
    or has_table_privilege('authenticated', 'public.wall_snippets', 'INSERT')
    or not has_function_privilege('authenticated', 'public.get_wall_feed()', 'EXECUTE')
    or has_function_privilege('anon', 'public.get_wall_feed()', 'EXECUTE')
  then
    raise exception 'Wall permissions are incorrect';
  end if;

  first_feed := public.get_wall_feed();
  first_pair := first_feed -> 'pairs' -> 0;
  if jsonb_array_length(first_feed -> 'pairs') <> 1
    or first_pair -> 'book' ->> 'isbn13' <> '9799870000002'
    or first_pair -> 'snippets' -> 0 ->> 'body' like 'Draft %'
  then
    raise exception 'Wall must publish only approved copy for complete source pairs';
  end if;

  perform public.get_wall_feed();
  if (select count(*) from public.wall_snippets) <> 1 then
    raise exception 'Repeated calls within one slot must not publish duplicates';
  end if;
end;
$$;

update public.adaptation_comparisons
set editorial_status = 'APPROVED', reviewed_at = now()
where isbn13 = '9799870000001';

create or replace function public.current_wall_slot()
returns timestamptz
language sql
stable
as $$ select timestamptz '2099-01-01 00:30:00+00' $$;

do $$
declare
  second_feed jsonb;
begin
  second_feed := public.get_wall_feed();
  if second_feed -> 'pairs' -> 0 -> 'book' ->> 'isbn13' <> '9799870000001' then
    raise exception 'A pair distinct from the previous slot should be preferred';
  end if;
  if (select count(*) from public.wall_snippets) <> 2 then
    raise exception 'The next half-hour slot should publish one new snippet';
  end if;
end;
$$;

delete from public.adaptation_comparisons
where isbn13 in ('9799870000001', '9799870000002');

insert into public.book_connections (
  isbn13,
  mode,
  rank,
  partner_isbn13,
  connection_category,
  connection_detail
) values (
  '9799870000001',
  'MOVIE',
  1,
  '9799870000003',
  'The Director',
  'Directed by the same filmmaker'
);

create or replace function public.current_wall_slot()
returns timestamptz
language sql
stable
as $$ select timestamptz '2099-01-01 01:00:00+00' $$;

do $$
declare
  feed jsonb;
  first_pair jsonb;
  newest jsonb;
  older jsonb;
  original_snapshot jsonb;
begin
  original_snapshot := (
    select pair_snapshot
    from public.wall_snippets
    where isbn13 = '9799870000001'
    order by slot_start
    limit 1
  );
  update public.catalog_items
  set movie_title = 'Wall film 1 revised'
  where isbn13 = '9799870000001';

  feed := public.get_wall_feed();
  first_pair := feed -> 'pairs' -> 0;
  newest := first_pair -> 'snippets' -> 0;
  older := first_pair -> 'snippets' -> 1;

  if first_pair -> 'book' ->> 'isbn13' <> '9799870000001'
    or newest ->> 'type' <> 'COMMON_THREAD'
    or newest -> 'partner' ->> 'isbn13' <> '9799870000003'
    or newest ->> 'connectionMode' <> 'MOVIE'
    or newest ->> 'publishedAt' < older ->> 'publishedAt'
  then
    raise exception 'Common threads must be complete and snippet order must be newest first';
  end if;
  if (
    select pair_snapshot
    from public.wall_snippets
    where isbn13 = '9799870000001'
    order by slot_start
    limit 1
  ) <> original_snapshot
  then
    raise exception 'Published pair snapshots must be immutable';
  end if;
  if first_pair -> 'book' ->> 'movieTitle' <> 'Wall film 1 revised' then
    raise exception 'The newest source snapshot should contain current catalogue metadata';
  end if;
end;
$$;

set local role authenticated;
do $$
begin
  if jsonb_array_length(public.get_wall_feed() -> 'pairs') < 1 then
    raise exception 'Authenticated readers must be able to request the Wall';
  end if;
end;
$$;
reset role;

rollback;
