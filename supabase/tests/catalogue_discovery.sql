begin;

insert into public.catalog_items (
  isbn13, book_title, author, cover_theme, tmdb_id, movie_title, release_year,
  director, lead_profile_paths, setting_hint, character_hint, story_premise, premise_short,
  premise_decoys, premise_keywords, scheduled_date
)
select
  '979900000000' || n, 'Discovery test ' || n, 'Test author', 'scifi_teal',
  case when n = 2 then null else 42 end,
  case when n = 5 then '' else 'Test film' end,
  2020, 'Director',
  case when n = 1 then '["/actor-one.jpg", null]'::jsonb else null end,
  'Setting', 'Characters', 'Complete story premise.', 'Original premise',
  case when n = 4 then null else array['Different premise', 'Another premise'] end,
  array['Keyword', 'Another keyword'],
  case when n = 3 then public.current_puzzle_date() + 1 else null end
from generate_series(1, 6) as n;

insert into auth.users (id)
select ('99999999-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid
from generate_series(1, 6) as n;

insert into public.user_library (user_id, isbn13)
select users.id, item.isbn13
from auth.users as users
cross join public.catalog_items as item
where users.id::text like '99999999-0000-0000-0000-%'
  and users.id::text <= '99999999-0000-0000-0000-000000000005'
  and item.isbn13 between '9799000000001' and '9799000000005';

insert into public.popular_seed_items (isbn13, priority)
values ('9799000000002', 1), ('9799000000003', 2), ('9799000000006', 3);

do $$
begin
  if to_regclass('public.premise_preparation_jobs') is not null
    or to_regclass('public.puzzle_preparation_jobs') is not null
    or to_regclass('public.book_search_cache') is not null
    or to_regprocedure('public.request_premise_preparation(text,uuid,text,text,text,text,integer,integer)') is not null
  then
    raise exception 'Retired runtime generation/cache objects still exist';
  end if;
  if has_table_privilege('anon', 'public.discoverable_adaptations', 'select') then
    raise exception 'Anonymous unauthenticated catalogue access must remain denied';
  end if;
  if has_table_privilege('anon', 'public.find_catalogue_adaptations', 'select') then
    raise exception 'Anonymous unauthenticated Find catalogue access must remain denied';
  end if;
  if not exists (
    select 1 from pg_class
    where oid = 'public.discoverable_adaptations'::regclass
      and reloptions @> array['security_invoker=true']
  ) then
    raise exception 'Discovery must retain underlying catalogue RLS';
  end if;
  if not exists (
    select 1 from pg_class
    where oid = 'public.find_catalogue_adaptations'::regclass
      and reloptions @> array['security_invoker=true']
  ) then
    raise exception 'Find must retain underlying catalogue RLS';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '99999999-0000-0000-0000-000000000001', true);

do $$
begin
  if (
    select array_agg(isbn13 order by isbn13)
    from public.discoverable_adaptations
    where isbn13 like '979900000000%'
  ) is distinct from array['9799000000001', '9799000000006'] then
    raise exception 'Discovery exposed an unadapted, future, blank or incomplete item';
  end if;
  if (
    select array_agg(isbn13 order by isbn13)
    from public.find_catalogue_adaptations
    where isbn13 like '979900000000%'
  ) is distinct from
    array['9799000000001', '9799000000003', '9799000000004', '9799000000006'] then
    raise exception 'Find did not include future scheduled catalogue adaptations';
  end if;
  if not exists (
    select 1
    from public.find_catalogue_adaptations
    where isbn13 = '9799000000003'
      and setting_hint = 'Setting'
      and character_hint = 'Characters'
      and story_premise = 'Complete story premise.'
      and premise_short = 'Original premise'
      and premise_decoys = array['Different premise', 'Another premise']
      and premise_keywords = array['Keyword', 'Another keyword']
      and premise_available
  ) then
    raise exception 'Find did not expose future-scheduled premise content';
  end if;
  if exists (
    select 1 from public.get_popular_books(null, 20)
    where isbn13 in ('9799000000002', '9799000000003', '9799000000004', '9799000000005')
  ) then
    raise exception 'Popular exposed an ineligible organic or curated book';
  end if;
  if not exists (
    select 1 from public.get_popular_books(null, 20)
    where isbn13 = '9799000000001' and source = 'organic' and reader_count = 5
      and lead_profile_paths = '["/actor-one.jpg", null]'::jsonb
  ) or not exists (
    select 1 from public.get_popular_books(7, 20)
    where isbn13 = '9799000000006' and source = 'curated' and reader_count is null
  ) then
    raise exception 'Playable organic rankings or curated fallback were lost';
  end if;
  if not exists (
    select 1 from public.user_library where isbn13 = '9799000000002'
  ) or not exists (
    select 1 from public.catalog_items where isbn13 = '9799000000002'
  ) then
    raise exception 'Legacy unadapted library/catalogue data must remain accessible';
  end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '99999999-0000-0000-0000-000000000006', true);

do $$
begin
  if (
    select array_agg(isbn13 order by isbn13)
    from public.find_catalogue_adaptations
    where isbn13 like '979900000000%'
  ) is distinct from
    array['9799000000001', '9799000000004', '9799000000006'] then
    raise exception 'Find bypassed catalogue RLS for an unsaved future adaptation';
  end if;
end;
$$;

rollback;
