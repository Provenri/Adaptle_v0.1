alter table public.catalog_items
  add column lead_profile_paths jsonb;

comment on column public.catalog_items.lead_profile_paths is
  'TMDB profile paths aligned with lead_actors and lead_characters; null entries indicate no portrait.';

create or replace view public.discoverable_adaptations
with (security_invoker = true)
as
select *
from public.catalog_items
where (scheduled_date is null or scheduled_date <= public.current_puzzle_date())
  and tmdb_id is not null
  and nullif(btrim(movie_title), '') is not null
  and release_year is not null
  and nullif(btrim(director), '') is not null
  and nullif(btrim(setting_hint), '') is not null
  and nullif(btrim(character_hint), '') is not null
  and nullif(btrim(premise_short), '') is not null
  and cardinality(premise_decoys) = 2
  and cardinality(premise_keywords) >= 2;

revoke all on public.discoverable_adaptations from public, anon;
grant select on public.discoverable_adaptations to authenticated, service_role;

drop function public.get_popular_books(integer, integer);

create function public.get_popular_books(
  p_period_days integer default null,
  p_limit integer default 10
)
returns table (
  isbn13 text, book_title text, author text, publication_year integer,
  genre text, cover_theme text, tmdb_id integer, movie_title text,
  release_year integer, director text, movie_poster_path text,
  lead_actors jsonb, lead_characters jsonb, lead_profile_paths jsonb,
  setting_hint text, character_hint text, story_premise text, premise_short text,
  premise_decoys text[], premise_keywords text[], source text, reader_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with organic as (
    select shelf.isbn13, count(distinct shelf.user_id)::integer as reader_count
    from public.user_library as shelf
    join public.discoverable_adaptations as item on item.isbn13 = shelf.isbn13
    where p_period_days is null
      or shelf.saved_at >= now() - make_interval(days => greatest(0, p_period_days))
    group by shelf.isbn13
    having count(distinct shelf.user_id) >= 5
  ),
  organic_books as (
    select item.*, 'organic'::text as source, organic.reader_count,
      0::integer as source_rank, 0::integer as seed_priority
    from organic
    join public.discoverable_adaptations as item on item.isbn13 = organic.isbn13
  ),
  seed_books as (
    select item.*, 'curated'::text as source, null::integer as reader_count,
      1::integer as source_rank, seed.priority as seed_priority
    from public.popular_seed_items as seed
    join public.discoverable_adaptations as item on item.isbn13 = seed.isbn13
    where seed.active
      and not exists (select 1 from organic_books as organic where organic.isbn13 = item.isbn13)
  ),
  recommendations as (
    select * from organic_books
    union all
    select * from seed_books
  )
  select
    recommendations.isbn13, recommendations.book_title, recommendations.author,
    recommendations.publication_year, recommendations.genre, recommendations.cover_theme,
    recommendations.tmdb_id, recommendations.movie_title, recommendations.release_year,
    recommendations.director, recommendations.movie_poster_path, recommendations.lead_actors,
    recommendations.lead_characters, recommendations.lead_profile_paths,
    recommendations.setting_hint, recommendations.character_hint,
    recommendations.story_premise, recommendations.premise_short,
    recommendations.premise_decoys, recommendations.premise_keywords,
    recommendations.source, recommendations.reader_count
  from recommendations
  order by recommendations.source_rank, recommendations.reader_count desc nulls last,
    recommendations.seed_priority, recommendations.book_title
  limit greatest(1, least(coalesce(p_limit, 10), 20));
$$;

revoke all on function public.get_popular_books(integer, integer) from public;
grant execute on function public.get_popular_books(integer, integer) to authenticated;
grant execute on function public.get_popular_books(integer, integer) to service_role;

drop function public.fill_verified_adaptation(
  uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb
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
  p_lead_profile_paths jsonb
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
      lead_profile_paths = coalesce(lead_profile_paths, p_lead_profile_paths)
  where isbn13 = p_isbn13 and tmdb_id is null and movie_title is null
    and book_title = p_book_title and author = p_author
    and (scheduled_date is null or scheduled_date <= public.current_puzzle_date());
  if not found then raise exception 'Catalog changed during verification'; end if;
  return true;
end;
$$;

revoke all on function public.fill_verified_adaptation(
  uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.fill_verified_adaptation(
  uuid, text, text, text, text, integer, text, integer, text, text, jsonb, jsonb, jsonb
) to service_role;
