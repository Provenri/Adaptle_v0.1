-- Run only against a disposable test database: dblink sessions commit their work.
create extension dblink;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000003');
insert into public.catalog_items (isbn13, book_title, author, cover_theme) values
  ('9780000000011', 'Original A', 'Author', 'literary_terracotta'),
  ('9780000000012', 'Replacement A', 'Author', 'literary_terracotta'),
  ('9780000000013', 'Original B', 'Author', 'literary_terracotta'),
  ('9780000000014', 'Replacement B', 'Author', 'literary_terracotta'),
  ('9780000000015', 'Book C', 'Author', 'literary_terracotta'),
  ('9780000000016', 'Book D', 'Author', 'literary_terracotta');
insert into public.user_library (user_id, isbn13) values
  ('00000000-0000-4000-8000-000000000003', '9780000000011'),
  ('00000000-0000-4000-8000-000000000003', '9780000000013'),
  ('00000000-0000-4000-8000-000000000003', '9780000000015'),
  ('00000000-0000-4000-8000-000000000003', '9780000000016');
select dblink_connect('work', 'dbname=postgres application_name=adaptle_replacement_race');
select dblink_connect('cancel', 'dbname=postgres application_name=adaptle_cancellation_race');
select dblink_exec('work', 'set role authenticated');
select dblink_exec('cancel', 'set role authenticated');
select dblink_exec('work', 'set "request.jwt.claim.sub" = ''00000000-0000-4000-8000-000000000003''');
select dblink_exec('cancel', 'set "request.jwt.claim.sub" = ''00000000-0000-4000-8000-000000000003''');

select dblink_send_query('work', $$select public.replace_library_edition(
  '9780000000011', '9780000000012', 'race-complete'), pg_sleep(2)$$);
do $$
declare n integer := 0;
begin
  while not exists (select 1 from pg_stat_activity
    where application_name = 'adaptle_replacement_race' and wait_event = 'PgSleep') loop
    n := n + 1;
    if n > 100 then raise exception 'Replacement did not reach the race barrier'; end if;
    perform pg_sleep(0.02);
  end loop;
end $$;
do $$
declare completed boolean;
begin
  select result into completed from dblink('cancel', $query$select public.cancel_library_edition_replacement(
    '9780000000011', '9780000000012', 'race-complete')$query$) as x(result boolean);
  if not completed then raise exception 'Cancellation missed the in-flight commit'; end if;
end $$;
select * from dblink_get_result('work') as x(result text, slept text);
select * from dblink_get_result('work') as x(result text, slept text);

select dblink_send_query('cancel', $$select public.cancel_library_edition_replacement(
  '9780000000013', '9780000000014', 'race-cancel'), pg_sleep(2)$$);
do $$
declare n integer := 0;
begin
  while not exists (select 1 from pg_stat_activity
    where application_name = 'adaptle_cancellation_race' and wait_event = 'PgSleep') loop
    n := n + 1;
    if n > 100 then raise exception 'Cancellation did not reach the race barrier'; end if;
    perform pg_sleep(0.02);
  end loop;
end $$;
select * from dblink('work', $$select public.replace_library_edition(
  '9780000000013', '9780000000014', 'race-cancel')$$, false) as x(result text);
select * from dblink_get_result('cancel') as x(result boolean, slept text);
select * from dblink_get_result('cancel') as x(result boolean, slept text);
do $$
begin
  if not exists (select 1 from public.user_library where isbn13 = '9780000000012')
    or exists (select 1 from public.user_library where isbn13 = '9780000000011')
    or not exists (select 1 from public.user_library where isbn13 = '9780000000013')
    or exists (select 1 from public.user_library where isbn13 = '9780000000014') then
    raise exception 'Concurrent replacement/cancellation produced an incorrect shelf';
  end if;
end $$;
select dblink_exec('work', 'reset role');
select dblink_exec('work', 'set role service_role');
select dblink_send_query('work', $$select public.fill_verified_adaptation(
  '00000000-0000-4000-8000-000000000003', '9780000000015', 'race-verified',
  'Book C', 'Author', 42, 'Verified film', null, null, null, null, null), pg_sleep(2)$$);
do $$
declare n integer := 0;
begin
  while not exists (select 1 from pg_stat_activity
    where application_name = 'adaptle_replacement_race' and wait_event = 'PgSleep') loop
    n := n + 1;
    if n > 100 then raise exception 'Verification did not reach the race barrier'; end if;
    perform pg_sleep(0.02);
  end loop;
end $$;
do $$
declare completed boolean;
begin
  select result into completed from dblink('cancel', $query$select public.cancel_library_adaptation_update(
    '9780000000015', 'race-verified')$query$) as x(result boolean);
  if not completed then raise exception 'Cancellation missed the verified update'; end if;
end $$;
select * from dblink_get_result('work') as x(result boolean, slept text);
select * from dblink_get_result('work') as x(result boolean, slept text);
select dblink_send_query('cancel', $$select public.cancel_library_adaptation_update(
  '9780000000016', 'race-cancel-verified'), pg_sleep(2)$$);
do $$
declare n integer := 0;
begin
  while not exists (select 1 from pg_stat_activity
    where application_name = 'adaptle_cancellation_race' and wait_event = 'PgSleep') loop
    n := n + 1;
    if n > 100 then raise exception 'Cancellation did not reach the verification barrier'; end if;
    perform pg_sleep(0.02);
  end loop;
end $$;
select * from dblink('work', $$select public.fill_verified_adaptation(
  '00000000-0000-4000-8000-000000000003', '9780000000016', 'race-cancel-verified',
  'Book D', 'Author', 99, 'Cancelled film', null, null, null, null, null)$$, false) as x(result boolean);
select * from dblink_get_result('cancel') as x(result boolean, slept text);
do $$
begin
  if not exists (select 1 from public.catalog_items where isbn13 = '9780000000015' and tmdb_id = 42)
    or exists (select 1 from public.catalog_items where isbn13 = '9780000000016' and tmdb_id is not null) then
    raise exception 'Concurrent verification/cancellation produced incorrect catalog facts';
  end if;
end $$;
select dblink_disconnect('work');
select dblink_disconnect('cancel');
