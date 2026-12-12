begin;

insert into auth.users (id) values ('00000000-0000-4000-8000-000000000009');
insert into public.catalog_items (isbn13, book_title, author, cover_theme) values
  ('9799850000001', 'Old payload', 'Author', 'literary_terracotta'),
  ('9799850000002', 'New payload', 'Author', 'literary_terracotta'),
  ('9799850000003', 'Cancelled payload', 'Author', 'literary_terracotta');
insert into public.user_library (user_id, isbn13)
select '00000000-0000-4000-8000-000000000009', isbn13
from public.catalog_items where isbn13 in ('9799850000001', '9799850000002', '9799850000003');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000009', true);
select public.cancel_library_adaptation_update('9799850000003', 'cancelled-old-payload');
do $$
begin
  perform public.fill_verified_adaptation(
    '00000000-0000-4000-8000-000000000009', '9799850000001',
    'forged-old-payload', 'Old payload', 'Author', 42, 'Film', 2000,
    null, null, null, null, null
  );
  raise exception 'An authenticated client could invoke the old service payload';
exception when insufficient_privilege then null;
end;
$$;

reset role;
set local role service_role;
do $$
begin
  if not public.fill_verified_adaptation(
    p_user_id => '00000000-0000-4000-8000-000000000009',
    p_isbn13 => '9799850000001', p_operation_id => 'old-payload',
    p_book_title => 'Old payload', p_author => 'Author', p_tmdb_id => 42,
    p_movie_title => 'Film', p_release_year => 2000, p_director => null,
    p_poster_path => null, p_lead_actors => '["Actor"]',
    p_lead_characters => '["Character"]', p_lead_profile_paths => '["/actor.jpg"]'
  ) then raise exception 'The current production Edge Function payload failed'; end if;
  if not public.fill_verified_adaptation(
    p_user_id => '00000000-0000-4000-8000-000000000009',
    p_isbn13 => '9799850000002', p_operation_id => 'new-payload',
    p_book_title => 'New payload', p_author => 'Author', p_tmdb_id => 43,
    p_movie_title => 'New film', p_release_year => 2001, p_director => null,
    p_poster_path => null, p_lead_actors => '["Another actor"]',
    p_lead_characters => '["Another character"]', p_lead_profile_paths => '["/another.jpg"]',
    p_lead_actor_genders => '[2]'
  ) then raise exception 'The new Edge Function payload failed'; end if;
  if not exists (
    select 1 from public.catalog_items
    where isbn13 = '9799850000001' and lead_profile_paths = '["/actor.jpg"]'::jsonb
      and lead_actor_genders is null
  ) or not exists (
    select 1 from public.catalog_items
    where isbn13 = '9799850000002' and lead_actor_genders = '[2]'::jsonb
  ) then raise exception 'Optional metadata was lost or invented'; end if;
  begin
    perform public.fill_verified_adaptation(
      '00000000-0000-4000-8000-000000000009', '9799850000003',
      'cancelled-old-payload', 'Cancelled payload', 'Author', 42, 'Film', 2000,
      null, null, null, null, null
    );
    raise exception 'The old payload bypassed cancellation fencing';
  exception when raise_exception then
    if sqlerrm <> 'Update was cancelled or the operation ID is already in use' then raise; end if;
  end;
end;
$$;

rollback;
