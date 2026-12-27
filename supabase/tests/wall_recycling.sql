begin;

delete from public.wall_snippets;

alter view public.find_catalogue_adaptations rename to wall_recycle_test_catalogue;
create view public.find_catalogue_adaptations
  with (security_invoker = false, security_barrier = true)
as
select * from public.wall_recycle_test_catalogue
where isbn13 like '979996%';

revoke all on public.find_catalogue_adaptations from public, anon;
grant select on public.find_catalogue_adaptations to authenticated, service_role;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path, story_premise
)
select
  '979996000000' || series,
  'Recycle book ' || series,
  'Recycle author',
  1990 + series,
  'Drama',
  'literary_terracotta',
  'https://example.invalid/recycle-' || series || '.jpg',
  'Recycle publisher',
  3000 + series,
  'Recycle film ' || series,
  2000 + series,
  'Recycle director',
  '/recycle-' || series || '.jpg',
  'A complete premise for recycle pair ' || series || '.'
from generate_series(1, 3) as series;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path, story_premise
)
values (
  '9799969000001', 'Recycle partner', 'Partner author', 1980, 'Drama',
  'literary_terracotta', 'https://example.invalid/recycle-partner.jpg', 'Partner publisher',
  3999, 'Recycle partner film', 1990, 'Partner director', '/recycle-partner.jpg',
  'A complete premise for the recycle partner.'
);

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
)
select
  isbn13, 'REMIX', 'Reviewed', 'EITHER',
  'Read the complete written story.', 'Watch the shorter screen story.',
  'The versions share a premise but change the emphasis.', 'APPROVED', now()
from public.catalog_items
where isbn13 like '979996000000%';

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
)
select
  isbn13, 'BOOK', 1, '9799969000001',
  'The Author', 'Both books are tied to the same creative tradition.'
from public.catalog_items
where isbn13 like '979996000000%';

insert into auth.users (id)
values ('00000000-0000-4000-8000-000000000066');

insert into public.user_wall_shares (
  user_id, isbn13, shared_alias, pair_snapshot, shared_at
)
select
  '00000000-0000-4000-8000-000000000066',
  candidate.isbn13,
  'Cycle Reader',
  candidate.pair_snapshot,
  timestamptz '2098-12-31 23:00:00+00'
from public.wall_snippet_candidates() as candidate
where candidate.isbn13 like '979996000000%'
  and candidate.snippet_type = 'WHY_READ';

do $$
declare
  slot timestamptz;
begin
  for slot in
    select timestamptz '2099-01-01 00:00:00+00' + (slot_number * interval '4 hours')
    from generate_series(0, 2) as slot_number
  loop
    perform public.publish_wall_slot(slot);
  end loop;

  if (
    select count(distinct isbn13)
    from public.wall_snippets
    where publication_cycle = 1
      and publication_event = 'INTRODUCTION'
  ) <> 3 then
    raise exception 'The initial cycle must introduce all eligible pairs';
  end if;

  perform public.publish_wall_slot(timestamptz '2099-01-01 12:00:00+00');
end;
$$;

create or replace function public.current_wall_slot()
returns timestamptz
language sql
stable
as $$ select timestamptz '2099-01-01 12:00:00+00' $$;

do $$
declare
  recycled_isbn text;
  feed jsonb;
  recycled_pair jsonb;
begin
  select isbn13
  into recycled_isbn
  from public.wall_snippets
  where publication_cycle = 2
    and publication_event = 'INTRODUCTION'
  order by published_at
  limit 1;

  if recycled_isbn is null then
    raise exception 'A depleted initial pool must start a recycle cycle';
  end if;
  if (
    select count(*)
    from public.wall_snippets
    where isbn13 = recycled_isbn and publication_cycle = 2
  ) <> 4 then
    raise exception 'A recycled introduction must publish all base Comparisons and one Thread';
  end if;

  feed := public.get_wall_feed();
  select pair
  into recycled_pair
  from jsonb_array_elements(feed -> 'pairs') as pair
  where pair -> 'book' ->> 'isbn13' = recycled_isbn;

  if recycled_pair is null
    or jsonb_array_length(recycled_pair -> 'snippets') <> 4
    or not (recycled_pair -> 'sharedByAliases' ? 'Cycle Reader')
    or recycled_pair ->> 'source' <> 'ADAPTLE'
  then
    raise exception 'A recycled card must use its latest cycle and retain user attribution';
  end if;
  if (
    select count(*)
    from public.wall_snippets
    where isbn13 = recycled_isbn
  ) <> 8 then
    raise exception 'Recycling must retain the prior publication history';
  end if;
end;
$$;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path, story_premise
)
values (
  '9799960000004', 'New recycle book', 'Recycle author', 2004, 'Drama',
  'literary_terracotta', 'https://example.invalid/recycle-4.jpg', 'Recycle publisher',
  3004, 'New recycle film', 2014, 'Recycle director', '/recycle-4.jpg',
  'A complete premise for the newly eligible pair.'
);

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
)
values (
  '9799960000004', 'REMIX', 'Reviewed', 'EITHER',
  'Read the newly eligible written story.', 'Watch the newly eligible screen story.',
  'A newly eligible pair should enter before another recycle.', 'APPROVED', now()
);

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
)
values (
  '9799960000004', 'BOOK', 1, '9799969000001',
  'The Author', 'Both books share the newly eligible creative context.'
);

do $$
begin
  perform public.publish_wall_slot(timestamptz '2099-01-01 16:00:00+00');

  if (
    select count(*)
    from public.wall_snippets
    where isbn13 = '9799960000004'
      and publication_cycle = 2
      and publication_event = 'INTRODUCTION'
  ) <> 4 then
    raise exception 'A newly eligible pair must enter before another recycled pair';
  end if;
end;
$$;

rollback;
