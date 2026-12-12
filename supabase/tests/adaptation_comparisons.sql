begin;

create or replace function public._test_assert(condition boolean, message text)
returns void
language plpgsql
as $$
begin
  if not coalesce(condition, false) then
    raise exception 'Test assertion failed: %', message;
  end if;
end;
$$;

do $$
declare
  published_isbn text := '9780000000901';
  future_isbn text := '9780000000902';
  user_id uuid := '00000000-0000-0000-0000-000000000901';
begin
  delete from public.catalog_items where isbn13 in (published_isbn, future_isbn);
  insert into public.catalog_items (
    isbn13, book_title, author, cover_theme, metadata_source,
    tmdb_id, movie_title, scheduled_date
  )
  values
    (published_isbn, 'Published Test', 'Test Author', 'scifi_teal',
      'wikidata_openlibrary', 1, 'Published Film', null),
    (future_isbn, 'Future Test', 'Test Author', 'scifi_teal',
      'wikidata_openlibrary', 2, 'Future Film', current_date + 10);

  insert into public.adaptation_comparisons (
    isbn13, archetype, badge_label, recommended_order,
    read_first_if, watch_first_if, one_line_verdict,
    book_source, movie_source, sources_retrieved_at,
    editorial_status, reviewed_at
  )
  values
    (published_isbn, 'REMIX', 'Different Stories', 'EITHER',
      'You want the book''s distinct structure.', 'You want the film''s distinct approach.',
      'Same premise, different journeys.', 'GOOGLE_BOOKS', 'TMDB', now(),
      'APPROVED', now()),
    (future_isbn, 'LORE_ICEBERG', 'Orient First', 'MOVIE_FIRST',
      'You want to decode the world in prose.', 'You want a visual map before reading.',
      'Use the film as an orientation.', 'GOOGLE_BOOKS', 'TMDB', now(),
      'APPROVED', now());

  perform set_config('role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', user_id::text, false);
  perform public._test_assert(
    (select count(*) = 2 from public.adaptation_comparisons where isbn13 in (published_isbn, future_isbn)),
    'Approved comparisons should be readable regardless of catalogue schedule'
  );
  perform public._test_assert(
    (select count(*) = 0 from public.adaptation_comparisons
      where isbn13 = published_isbn and editorial_status <> 'APPROVED'),
    'Draft or rejected comparisons must not be readable'
  );

  perform set_config('role', 'postgres', false);
  update public.adaptation_comparisons
    set editorial_status = 'DRAFT', reviewed_at = null
    where isbn13 = published_isbn;

  perform set_config('role', 'authenticated', false);
  perform set_config('request.jwt.claim.sub', user_id::text, false);
  perform public._test_assert(
    (select count(*) = 0 from public.adaptation_comparisons where isbn13 = published_isbn),
    'A draft comparison should not be readable'
  );
end;
$$;

rollback;
