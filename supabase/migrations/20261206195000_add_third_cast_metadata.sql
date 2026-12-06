alter table public.catalog_items
  add column lead_actor_genders jsonb;

comment on column public.catalog_items.lead_actor_genders is
  'TMDB gender values aligned with lead_actors: 0 unknown, 1 female, 2 male, 3 non-binary.';

drop function public.fill_verified_adaptation(
  uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb, jsonb
);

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
  p_lead_characters jsonb,
  p_lead_profile_paths jsonb,
  p_lead_actor_genders jsonb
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
      lead_characters = coalesce(lead_characters, p_lead_characters),
      lead_profile_paths = coalesce(lead_profile_paths, p_lead_profile_paths),
      lead_actor_genders = coalesce(lead_actor_genders, p_lead_actor_genders)
  where isbn13 = p_isbn13 and tmdb_id is null and movie_title is null
    and book_title = p_book_title and author = p_author
    and (scheduled_date is null or scheduled_date <= public.current_puzzle_date());
  if not found then raise exception 'Catalog changed during verification'; end if;
  return true;
end;
$$;

revoke all on function public.fill_verified_adaptation(
  uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.fill_verified_adaptation(
  uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb, jsonb, jsonb
) to service_role;
