begin;

insert into public.catalog_items
  (isbn13, book_title, author, cover_theme, director, setting_hint, scheduled_date)
values
  ('9780000000001', 'Original', 'Author', 'literary_terracotta', 'Existing director', 'Protected hint', null),
  ('9780000000002', 'Replacement', 'Author', 'literary_terracotta', null, null, null),
  ('9780000000003', 'Hidden', 'Author', 'literary_terracotta', null, null, current_date + 10),
  ('9780000000004', 'Already saved', 'Author', 'literary_terracotta', null, null, null);
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
insert into public.user_library (user_id, isbn13) values
  ('00000000-0000-4000-8000-000000000001', '9780000000001'),
  ('00000000-0000-4000-8000-000000000001', '9780000000004');
insert into public.library_recommendations (user_id, isbn13, recommendation) values
  ('00000000-0000-4000-8000-000000000001', '9780000000001', 'BOTH');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare failed boolean;
begin
  failed := false;
  begin
    perform public.replace_library_edition('9780000000001', '9780000000003', 'hidden');
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Hidden replacement was accepted'; end if;
  failed := false;
  begin
    perform public.replace_library_edition('9780000000001', '9780000000004', 'duplicate');
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Duplicate replacement was accepted'; end if;
  if not exists (select 1 from public.user_library where isbn13 = '9780000000001') then
    raise exception 'A failed replacement removed the original';
  end if;
  failed := false;
  begin
    perform public.fill_verified_adaptation(
      '00000000-0000-4000-8000-000000000001', '9780000000001',
      'forged', 'Original', 'Author', 42, 'Film', 2000, null, null, null, null
    );
  exception when insufficient_privilege then failed := true;
  end;
  if not failed then raise exception 'Client can write verified catalog facts'; end if;
  failed := false;
  begin
    insert into public.library_update_operations (user_id, operation_id, old_isbn, new_isbn, state)
    values ('00000000-0000-4000-8000-000000000001', 'forged', '9780000000001', '9780000000002', 'COMPLETED');
  exception when insufficient_privilege then failed := true;
  end;
  if not failed then raise exception 'Client can forge replacement receipts'; end if;
  if public.cancel_library_edition_replacement('9780000000001', '9780000000002', 'cancelled')
  then raise exception 'Unstarted replacement was marked completed'; end if;
  failed := false;
  begin
    perform public.replace_library_edition('9780000000001', '9780000000002', 'cancelled');
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Cancelled replacement was allowed to run'; end if;
  if public.cancel_library_adaptation_update('9780000000001', 'cancel-update')
  then raise exception 'Unstarted adaptation update was marked completed'; end if;
end $$;

reset role;
set local role service_role;
do $$
declare changed boolean; failed boolean := false;
begin
  begin
    perform public.fill_verified_adaptation(
      '00000000-0000-4000-8000-000000000001', '9780000000004',
      'stale-identity', 'Old title', 'Author', 99, 'Film', null, null, null, null, null
    );
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Changed book identity was accepted'; end if;
  failed := false;
  begin
    perform public.fill_verified_adaptation(
      '00000000-0000-4000-8000-000000000001', '9780000000001',
      'cancel-update', 'Original', 'Author', 99, 'Cancelled film', null, null, null, null, null
    );
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Cancelled adaptation update was allowed'; end if;
  changed := public.fill_verified_adaptation(
    '00000000-0000-4000-8000-000000000001', '9780000000001',
    'verified', 'Original', 'Author', 42, 'Verified film', 2000, 'New director', '/poster', '["Actor A","Actor B"]',
    '["Character A","Character B"]'
  );
  if not changed then raise exception 'Verified adaptation was not saved'; end if;
  if not exists (select 1 from public.catalog_items where isbn13 = '9780000000001'
      and tmdb_id = 42 and movie_title = 'Verified film' and director = 'Existing director'
      and setting_hint = 'Protected hint') then
    raise exception 'Existing catalog facts were overwritten';
  end if;
  failed := false;
  begin
    perform public.fill_verified_adaptation(
      '00000000-0000-4000-8000-000000000001', '9780000000001',
      'different-update', 'Original', 'Author', 99, 'Different film', null, null, null, null, null
    );
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Existing adaptation was overwritten'; end if;
  begin
    perform public.fill_verified_adaptation(
      '00000000-0000-4000-8000-000000000002', '9780000000001',
      'not-owned', 'Original', 'Author', 99, 'Different film', null, null, null, null, null
    );
    raise exception 'User without the book was accepted';
  exception when raise_exception then
    if sqlerrm = 'User without the book was accepted' then raise; end if;
  end;
end $$;

reset role;
set local role authenticated;
select public.replace_library_edition('9780000000001', '9780000000002', 'replace-1');
select public.replace_library_edition('9780000000001', '9780000000002', 'replace-1');
do $$
declare failed boolean := false;
begin
  if not public.cancel_library_adaptation_update('9780000000001', 'verified')
  then raise exception 'Completed update was mistaken for a cancellation'; end if;
  if not public.cancel_library_edition_replacement('9780000000001', '9780000000002', 'replace-1')
  then raise exception 'Completed replacement was mistaken for a cancellation'; end if;
  if exists (select 1 from public.user_library where isbn13 = '9780000000001')
    or not exists (select 1 from public.user_library where isbn13 = '9780000000002')
    or not exists (select 1 from public.library_recommendations
                   where isbn13 = '9780000000002' and recommendation = 'BOTH') then
    raise exception 'Replacement did not preserve the recommendation';
  end if;
  begin
    perform public.replace_library_edition('9780000000001', '9780000000002', 'different-operation');
  exception when others then failed := true;
  end;
  if not failed then raise exception 'Missing original was mistaken for a successful replacement'; end if;
end $$;
rollback;
