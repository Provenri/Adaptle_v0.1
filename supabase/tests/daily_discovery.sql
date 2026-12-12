begin;

-- Isolate the eligible pool without modifying any existing catalogue records.
alter view public.find_catalogue_adaptations rename to daily_discovery_test_catalogue;
create view public.find_catalogue_adaptations as
select * from public.daily_discovery_test_catalogue where isbn13 like '979986%';

create or replace function public.current_puzzle_date()
returns date language sql stable as $$ select date '2099-12-01' $$;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title, scheduled_date
)
select '979986000000' || n, 'Daily fixture ' || n, 'Tést Author', 'scifi_teal',
  42, 'Daily film ' || n, date '2100-01-01'
from generate_series(1, 8) as n;
insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title
) values (
  '9799860000009', ' DAILY FIXTURE 1! ', 'Test Author', 'scifi_teal', 42, 'Another edition'
);

do $$
declare
  first_set jsonb;
  next_set jsonb;
  repeated integer;
begin
  if has_function_privilege('anon', 'public.get_daily_discovery()', 'execute')
    or not has_function_privilege('authenticated', 'public.get_daily_discovery()', 'execute')
    or has_table_privilege('authenticated', 'public.daily_discovery_snapshots', 'INSERT')
    or has_table_privilege('authenticated', 'public.daily_discovery_snapshots', 'UPDATE')
    or has_table_privilege('authenticated', 'public.daily_discovery_snapshots', 'SELECT')
  then
    raise exception 'Daily snapshot permissions are incorrect';
  end if;
  first_set := public.get_daily_discovery();
  if first_set ->> 'pick_date' <> '2099-12-01'
    or jsonb_array_length(first_set -> 'picks') <> 6
    or (select count(distinct pick ->> 'work_key')
      from jsonb_array_elements(first_set -> 'picks') pick) <> 6
  then
    raise exception 'Daily picks must contain six distinct works and the server date';
  end if;

  update public.catalog_items set movie_title = 'Changed after publication'
  where isbn13 like '979986%';
  next_set := public.get_daily_discovery();
  if next_set <> first_set then
    raise exception 'A published snapshot changed after catalogue metadata changed';
  end if;
  if (select count(*) from public.daily_discovery_snapshots
      where pick_date = date '2099-12-01') <> 1 then
    raise exception 'Repeated calls must reuse a single snapshot';
  end if;
end;
$$;

create or replace function public.current_puzzle_date()
returns date language sql stable as $$ select date '2099-12-02' $$;

do $$
declare
  next_set jsonb := public.get_daily_discovery() -> 'picks';
  old_set jsonb := (select picks from public.daily_discovery_snapshots
    where pick_date = date '2099-12-01');
  repeated integer;
begin
  select count(*) into repeated
  from jsonb_array_elements(next_set) n
  where exists (select 1 from jsonb_array_elements(old_set) o
    where o ->> 'work_key' = n ->> 'work_key');
  if jsonb_array_length(next_set) <> 6 or repeated <> 4 then
    raise exception 'With eight works, the next day must include both unseen works and four backfills';
  end if;
end;
$$;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title
)
select '97998600000' || n, 'Daily fixture ' || n, 'Test Author', 'scifi_teal', 42, 'Film'
from generate_series(10, 15) as n;
create or replace function public.current_puzzle_date()
returns date language sql stable as $$ select date '2099-12-03' $$;

do $$
declare
  next_set jsonb := public.get_daily_discovery() -> 'picks';
begin
  if exists (
    select 1 from jsonb_array_elements(next_set) n,
      public.daily_discovery_snapshots s, jsonb_array_elements(s.picks) o
    where s.pick_date = date '2099-12-02'
      and n ->> 'work_key' = o ->> 'work_key'
  ) then
    raise exception 'Previous works must not repeat when six unseen works are available';
  end if;
end;
$$;

delete from public.catalog_items where isbn13 like '979986%' and isbn13 <> '9799860000001';
create or replace function public.current_puzzle_date()
returns date language sql stable as $$ select date '2099-12-04' $$;
do $$
begin
  if jsonb_array_length(public.get_daily_discovery() -> 'picks') <> 1 then
    raise exception 'A small pool must not manufacture six picks';
  end if;
end;
$$;

delete from public.catalog_items where isbn13 = '9799860000001';
create or replace function public.current_puzzle_date()
returns date language sql stable as $$ select date '2099-12-05' $$;
set local role authenticated;
do $$
begin
  if public.get_daily_discovery() -> 'picks' <> '[]'::jsonb then
    raise exception 'An empty pool must publish an empty snapshot for authenticated readers';
  end if;
end;
$$;
reset role;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title
) values ('9799860000001', 'A later addition', 'An Author', 'scifi_teal', 42, 'Film');
do $$
begin
  if public.get_daily_discovery() -> 'picks' <> '[]'::jsonb then
    raise exception 'Even an empty published set must remain fixed for its day';
  end if;
end;
$$;

rollback;
