begin;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title, scheduled_date
)
select '979988000000' || n, 'Thread test ' || n, 'Test author', 'scifi_teal',
  42, 'Test movie ' || n, public.current_puzzle_date() + 1
from generate_series(1, 4) as n;

insert into public.book_connections
  (isbn13, mode, rank, partner_isbn13, connection_category, connection_detail)
values
  ('9799880000001', 'BOOK', 1, '9799880000002', 'The Plot', 'Book connection'),
  ('9799880000001', 'BOOK', 2, '9799880000003', 'The Plot', 'Another book connection'),
  ('9799880000001', 'MOVIE', 1, '9799880000002', 'The Director', 'Movie connection'),
  ('9799880000001', 'MOVIE', 2, '9799880000004', 'The Plot', 'Another movie connection'),
  ('9799880000004', 'BOOK', 1, '9799880000003', 'The Plot', 'Other book'),
  ('9799880000004', 'BOOK', 2, '9799880000002', 'The Plot', 'Lower book rank'),
  ('9799880000004', 'MOVIE', 1, '9799880000002', 'The Director', 'Higher movie rank');

do $$
begin
  if has_function_privilege('anon', 'public.get_unified_book_connections(text)', 'execute')
    or not has_function_privilege('authenticated', 'public.get_unified_book_connections(text)', 'execute')
  then
    raise exception 'Unified connection permissions are incorrect';
  end if;
  if (
    select array_agg(isbn13)
    from public.get_unified_book_connections('9799880000001')
  ) is distinct from array['9799880000002', '9799880000003', '9799880000004'] then
    raise exception 'Unified connections should be deduplicated and ranked, including scheduled partners';
  end if;
  if not exists (
    select 1 from public.get_unified_book_connections('9799880000001')
    where isbn13 = '9799880000002' and mode = 'BOOK' and connection_detail = 'Book connection'
  ) then
    raise exception 'Equal-rank duplicates must use the book connection';
  end if;
  if not exists (
    select 1 from public.get_unified_book_connections('9799880000004')
    where isbn13 = '9799880000002' and mode = 'MOVIE' and connection_detail = 'Higher movie rank'
  ) then
    raise exception 'The higher-ranked duplicate must win regardless of mode';
  end if;
  if (select count(*) from public.get_book_connections('9799880000001')) <> 2 then
    raise exception 'The older connection RPC must remain compatible';
  end if;
  if exists (select 1 from public.get_unified_book_connections('9799880000099')) then
    raise exception 'A work without connections must return no rows';
  end if;
end;
$$;

rollback;
