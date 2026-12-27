begin;

delete from public.wall_snippets;

update public.adaptation_comparisons
set editorial_status = 'DRAFT', reviewed_at = null;

update public.adaptation_differences
set editorial_status = 'DRAFT', reviewed_at = null;

delete from public.book_connections;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path, story_premise
)
select
  '979993' || lpad(series::text, 7, '0'),
  'Cadence source ' || series,
  'Author',
  1990 + series,
  'Drama',
  'literary_terracotta',
  'https://example.invalid/source-' || series || '.jpg',
  'Publisher',
  1000 + series,
  'Cadence film ' || series,
  2000 + series,
  'Director',
  '/source-' || series || '.jpg',
  'A complete premise for cadence pair ' || series || '.'
from generate_series(1, 26) as series;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path, story_premise
)
values (
  '9799920000001', 'Cadence partner', 'Partner Author', 1980, 'Drama',
  'literary_terracotta', 'https://example.invalid/partner.jpg', 'Publisher',
  2001, 'Cadence partner film', 1990, 'Director', '/partner.jpg',
  'A complete premise for the partner.'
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
where isbn13 like '979993%';

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
)
select
  isbn13, 'BOOK', 1, '9799920000001',
  'The Author', 'Both books were written for this cadence test.'
from public.catalog_items
where isbn13 like '979993%';

insert into public.adaptation_differences (
  isbn13, position, category, detail, editorial_status, reviewed_at
)
select
  item.isbn13,
  difference.position,
  'PLOT',
  'Approved cadence difference ' || difference.position || '.',
  'APPROVED',
  now()
from public.catalog_items as item
cross join generate_series(1, 3) as difference(position)
where item.isbn13 like '979993%';

do $$
declare
  day_start timestamptz := timestamptz '2099-01-01 00:00:00+00';
  slot timestamptz;
  slot_number integer;
  slot_rows integer;
  prior_pair_rows integer;
  introduced_isbn text;
begin
  for slot_number in 0..23 loop
    slot := day_start + slot_number * interval '1 hour';

    perform public.publish_wall_slot(slot);

    select count(*)
    into slot_rows
    from public.wall_snippets
    where slot_start >= slot
      and slot_start < slot + interval '1 minute'
      and publication_kind = 'SCHEDULED'
      and isbn13 like '979993%';

    if mod(slot_number, 4) = 0 then
      if slot_rows <> 4 then
        raise exception 'Pair-introduction slot % published %, expected 4', slot_number, slot_rows;
      end if;

      select min(isbn13)
      into introduced_isbn
      from public.wall_snippets
      where slot_start >= slot
        and slot_start < slot + interval '1 minute'
        and publication_kind = 'SCHEDULED'
        and isbn13 like '979993%';

      select count(*)
      into prior_pair_rows
      from public.wall_snippets
      where isbn13 = introduced_isbn
        and slot_start < slot;

      if prior_pair_rows <> 0 then
        raise exception 'Introduction slot % reused an existing pair %', slot_number, introduced_isbn;
      end if;

      if (
        select count(distinct snippet_type)
        from public.wall_snippets
        where slot_start >= slot
          and slot_start < slot + interval '1 minute'
          and snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
      ) <> 3 or not exists (
        select 1
        from public.wall_snippets
        where slot_start >= slot
          and slot_start < slot + interval '1 minute'
          and snippet_type = 'COMMON_THREAD'
      ) then
        raise exception 'Introduction slot % lacks complete Comparisons and Thread snippets', slot_number;
      end if;

      if exists (
        select 1
        from public.wall_snippets
        where slot_start >= slot
          and slot_start < slot + interval '1 minute'
          and isbn13 = introduced_isbn
          and nullif(btrim(pair_snapshot ->> 'storyPremise'), '') is null
      ) then
        raise exception 'Introduction slot % lacks its premise snapshot', slot_number;
      end if;
    elsif slot_rows <> 1 then
      raise exception 'Snippet-addition slot % published %, expected 1', slot_number, slot_rows;
    end if;
  end loop;

  if (
    select count(distinct isbn13)
    from public.wall_snippets
    where publication_kind = 'SCHEDULED'
      and isbn13 like '979993%'
  ) <> 6 then
    raise exception 'A 24-slot day must introduce exactly 6 distinct pairs';
  end if;

  if (
    select count(*)
    from public.wall_snippets
    where publication_kind = 'SCHEDULED'
      and isbn13 like '979993%'
  ) <> 42 then
    raise exception 'A 24-slot day must publish 6 complete pair bundles and 18 additions';
  end if;

  select min(isbn13)
  into introduced_isbn
  from public.wall_snippets
  where isbn13 like '979993%';

  insert into public.adaptation_differences (
    isbn13, position, category, detail, editorial_status, reviewed_at
  ) values (
    introduced_isbn, 1, 'PLOT',
    'A newly reviewed plot difference added after the pair entered the Wall.',
    'APPROVED', now()
  );

  insert into public.book_connections (
    isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
  ) values (
    introduced_isbn, 'MOVIE', 2, '9799920000001',
    'The Plot', 'A newly reviewed screen connection added after introduction.'
  );

  if (
    select count(*)
    from public.wall_snippet_candidates() as candidate
    where candidate.isbn13 = introduced_isbn
      and candidate.snippet_type in ('SPECIFIC_DIFFERENCE', 'COMMON_THREAD')
      and not public.wall_snippet_candidate_published(
        candidate.isbn13,
        candidate.snippet_type,
        candidate.connection_category,
        candidate.connection_mode,
        candidate.partner_snapshot ->> 'isbn13'
      )
  ) <> 2 then
    raise exception 'Newly reviewed snippets must become future candidates for existing Wall pairs';
  end if;
end;
$$;

rollback;
