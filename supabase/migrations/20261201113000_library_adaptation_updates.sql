create table public.library_update_operations (
  user_id uuid not null references auth.users (id) on delete cascade,
  operation_id text not null,
  old_isbn text not null,
  new_isbn text not null,
  state text not null check (state in ('COMPLETED', 'CANCELLED')),
  created_at timestamptz not null default now(),
  primary key (user_id, operation_id)
);

alter table public.library_update_operations enable row level security;
revoke all on public.library_update_operations from public, anon, authenticated;
grant select, insert on public.library_update_operations to service_role;

create function public.replace_library_edition(
  p_old_isbn text, p_new_isbn text, p_operation_id text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_recommendation text;
begin
  if v_user_id is null or p_old_isbn !~ '^[0-9]{13}$' or p_new_isbn !~ '^[0-9]{13}$'
     or p_old_isbn = p_new_isbn
     or p_operation_id is null or p_operation_id !~ '^[A-Za-z0-9._-]{1,100}$' then
    raise exception 'Invalid library replacement';
  end if;
  insert into public.library_update_operations (user_id, operation_id, old_isbn, new_isbn, state)
    values (v_user_id, p_operation_id, p_old_isbn, p_new_isbn, 'COMPLETED')
    on conflict (user_id, operation_id) do nothing;
  if not found then
    if exists (select 1 from public.library_update_operations
               where user_id = v_user_id and operation_id = p_operation_id
                 and old_isbn = p_old_isbn and new_isbn = p_new_isbn and state = 'COMPLETED') then
      return;
    end if;
    raise exception 'Replacement was cancelled or the operation ID is already in use';
  end if;
  if not exists (select 1 from public.catalog_items where isbn13 = p_new_isbn
                 and (scheduled_date is null or scheduled_date <= public.current_puzzle_date())) then
    raise exception 'Replacement edition is not available';
  end if;

  perform 1 from public.user_library
    where user_id = v_user_id and isbn13 = p_old_isbn for update;
  if not found then
    raise exception 'Original edition is no longer saved';
  end if;
  if exists (select 1 from public.user_library
             where user_id = v_user_id and isbn13 = p_new_isbn) then
    raise exception 'Replacement edition is already saved';
  end if;

  select recommendation into v_recommendation from public.library_recommendations
    where user_id = v_user_id and isbn13 = p_old_isbn for update;
  insert into public.user_library (user_id, isbn13) values (v_user_id, p_new_isbn);
  if v_recommendation is not null then
    insert into public.library_recommendations (user_id, isbn13, recommendation)
      values (v_user_id, p_new_isbn, v_recommendation);
  end if;
  delete from public.user_library where user_id = v_user_id and isbn13 = p_old_isbn;
end;
$$;

revoke all on function public.replace_library_edition(text, text, text) from public, anon;
grant execute on function public.replace_library_edition(text, text, text) to authenticated;

create function public.cancel_library_edition_replacement(
  p_old_isbn text, p_new_isbn text, p_operation_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_state text;
begin
  if v_user_id is null or p_old_isbn is null or p_new_isbn is null
     or p_old_isbn !~ '^[0-9]{13}$' or p_new_isbn !~ '^[0-9]{13}$'
     or p_old_isbn = p_new_isbn or p_operation_id is null
     or p_operation_id !~ '^[A-Za-z0-9._-]{1,100}$' then
    raise exception 'Invalid library replacement';
  end if;
  insert into public.library_update_operations (user_id, operation_id, old_isbn, new_isbn, state)
    values (v_user_id, p_operation_id, p_old_isbn, p_new_isbn, 'CANCELLED')
    on conflict (user_id, operation_id) do nothing;
  select state into v_state from public.library_update_operations
    where user_id = v_user_id and operation_id = p_operation_id
      and old_isbn = p_old_isbn and new_isbn = p_new_isbn;
  if not found then raise exception 'Operation ID is already in use'; end if;
  return v_state = 'COMPLETED';
end;
$$;
revoke all on function public.cancel_library_edition_replacement(text, text, text) from public, anon;
grant execute on function public.cancel_library_edition_replacement(text, text, text) to authenticated;

create function public.cancel_library_adaptation_update(p_isbn13 text, p_operation_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_state text;
begin
  if v_user_id is null or p_isbn13 is null or p_isbn13 !~ '^[0-9]{13}$'
     or p_operation_id is null or p_operation_id !~ '^[A-Za-z0-9._-]{1,100}$' then
    raise exception 'Invalid library update';
  end if;
  insert into public.library_update_operations (user_id, operation_id, old_isbn, new_isbn, state)
    values (v_user_id, p_operation_id, p_isbn13, p_isbn13, 'CANCELLED')
    on conflict (user_id, operation_id) do nothing;
  select state into v_state from public.library_update_operations
    where user_id = v_user_id and operation_id = p_operation_id
      and old_isbn = p_isbn13 and new_isbn = p_isbn13;
  if not found then raise exception 'Operation ID is already in use'; end if;
  return v_state = 'COMPLETED';
end;
$$;
revoke all on function public.cancel_library_adaptation_update(text, text) from public, anon;
grant execute on function public.cancel_library_adaptation_update(text, text) to authenticated;

create function public.fill_verified_adaptation(
  p_user_id uuid,
  p_isbn13 text,
  p_operation_id text,
  p_book_title text,
  p_author text,
  p_tmdb_id integer,
  p_movie_title text,
  p_release_year integer,
  p_director text,
  p_poster_path text,
  p_lead_actors jsonb,
  p_lead_characters jsonb
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_user_id is null or p_isbn13 is null or p_isbn13 !~ '^[0-9]{13}$'
     or p_operation_id is null or p_operation_id !~ '^[A-Za-z0-9._-]{1,100}$' then
    raise exception 'Invalid library update';
  end if;
  insert into public.library_update_operations (user_id, operation_id, old_isbn, new_isbn, state)
    values (p_user_id, p_operation_id, p_isbn13, p_isbn13, 'COMPLETED')
    on conflict (user_id, operation_id) do nothing;
  if not found then
    if exists (select 1 from public.library_update_operations
               where user_id = p_user_id and operation_id = p_operation_id
                 and old_isbn = p_isbn13 and new_isbn = p_isbn13 and state = 'COMPLETED') then
      return true;
    end if;
    raise exception 'Update was cancelled or the operation ID is already in use';
  end if;
  perform 1 from public.user_library
    where user_id = p_user_id and isbn13 = p_isbn13 for update;
  if not found then raise exception 'Book is not in the library'; end if;

  update public.catalog_items
  set tmdb_id = p_tmdb_id,
      movie_title = p_movie_title,
      release_year = coalesce(release_year, p_release_year),
      director = coalesce(director, p_director),
      movie_poster_path = coalesce(movie_poster_path, p_poster_path),
      lead_actors = coalesce(lead_actors, p_lead_actors),
      lead_characters = coalesce(lead_characters, p_lead_characters)
  where isbn13 = p_isbn13 and tmdb_id is null and movie_title is null
    and book_title = p_book_title and author = p_author
    and (scheduled_date is null or scheduled_date <= public.current_puzzle_date());
  if not found then raise exception 'Catalog changed during verification'; end if;
  return true;
end;
$$;

revoke all on function public.fill_verified_adaptation(uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.fill_verified_adaptation(uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb) to service_role;
