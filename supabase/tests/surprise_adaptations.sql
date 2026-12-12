begin;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title, scheduled_date
)
select '979987000000' || n, 'Surprise fixture ' || n, 'Tést Author', 'scifi_teal',
  42, 'Test movie ' || n, public.current_puzzle_date() + 90
from generate_series(1, 4) as n;

do $$
declare
  fixture_isbns text[] := array[
    '9799870000001', '9799870000002', '9799870000003', '9799870000004'
  ];
  picks text[];
begin
  if has_function_privilege(
    'anon', 'public.get_surprise_adaptations(text[], text, text, text[], text[])', 'execute'
  ) or not has_function_privilege(
    'authenticated', 'public.get_surprise_adaptations(text[], text, text, text[], text[])', 'execute'
  ) then
    raise exception 'Surprise permissions are incorrect';
  end if;

  select array_agg(isbn13) into picks from public.get_surprise_adaptations(
    array['9799870000001'], 'no', 'yes', fixture_isbns
  );
  if cardinality(picks) <> 3 or '9799870000001' = any(picks) then
    raise exception 'Surprise must prefer three distinct non-excluded future adaptations';
  end if;

  select array_agg(isbn13) into picks from public.get_surprise_adaptations(
    array['9799870000001', '9799870000002'], 'any', 'yes', fixture_isbns[1:2]
  );
  if cardinality(picks) <> 2 or not (picks @> fixture_isbns[1:2]) then
    raise exception 'Small catalogues must backfill previous picks without duplicates';
  end if;

  if exists (
    select 1 from public.get_surprise_adaptations('{}', 'yes', 'yes', fixture_isbns)
  ) then
    raise exception 'Cover filters must exclude fixtures without covers';
  end if;

  select array_agg(isbn13) into picks from public.get_surprise_adaptations(
    '{}', 'any', 'yes', '{}', array['surprise fixture 1|test author']
  );
  if picks is distinct from fixture_isbns[1:1] then
    raise exception 'Saved editions must match normalized title and author across ISBNs';
  end if;

  if exists (
    select 1 from public.get_surprise_adaptations(
      '{}', 'any', 'no', fixture_isbns, array['surprise fixture 1|test author']
    ) where isbn13 = any(fixture_isbns)
  ) then
    raise exception 'Not-in-library filtering must exclude saved works';
  end if;

  if exists (
    select 1 from public.get_surprise_adaptations('{}', 'any', 'yes')
  ) then
    raise exception 'An empty saved library must return no matches';
  end if;
end;
$$;

rollback;
