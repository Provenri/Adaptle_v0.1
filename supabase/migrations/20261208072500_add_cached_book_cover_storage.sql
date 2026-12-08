insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'book-covers',
  'book-covers',
  true,
  1048576,
  array['image/webp']::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.catalog_items
  add column book_cover_url text,
  add column book_cover_storage_path text,
  add column book_cover_content_hash text,
  add column book_cover_byte_size integer check (book_cover_byte_size > 0),
  add column book_cover_width integer check (book_cover_width > 0),
  add column book_cover_height integer check (book_cover_height > 0),
  add column book_cover_source_variant text,
  add column book_cover_fetched_at timestamptz;

comment on column public.catalog_items.book_cover_url is
  'Permanent provider-neutral book cover URL used by clients.';
comment on column public.catalog_items.book_cover_storage_path is
  'Path in the public book-covers bucket; null for externally served covers.';
comment on column public.catalog_items.book_cover_content_hash is
  'SHA-256 hash of the optimized cover bytes.';
comment on column public.catalog_items.book_cover_source_variant is
  'Provider-specific source variant, such as ISBNdb image_original or a Google Books imageLinks key.';

update public.catalog_items
set
  book_cover_url = google_books_cover_url,
  book_cover_width = google_books_cover_width,
  book_cover_height = google_books_cover_height,
  book_cover_source_variant = google_books_cover_variant,
  book_cover_fetched_at = google_books_cover_validated_at
where google_books_cover_url is not null
  and book_cover_url is null;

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

drop function public.get_popular_books(integer, integer);

create function public.get_popular_books(
  p_period_days integer default null,
  p_limit integer default 10
)
returns table (
  isbn13 text, book_title text, author text, publication_year integer,
  genre text, cover_theme text, book_cover_url text, google_books_cover_url text,
  tmdb_id integer, movie_title text, release_year integer, director text,
  movie_poster_path text, lead_actors jsonb, lead_characters jsonb,
  lead_profile_paths jsonb, lead_actor_genders jsonb, setting_hint text,
  character_hint text, story_premise text, premise_short text,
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
    recommendations.book_cover_url, recommendations.google_books_cover_url,
    recommendations.tmdb_id, recommendations.movie_title, recommendations.release_year,
    recommendations.director, recommendations.movie_poster_path,
    recommendations.lead_actors, recommendations.lead_characters,
    recommendations.lead_profile_paths, recommendations.lead_actor_genders,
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
