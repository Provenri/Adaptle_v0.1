with first_pairs as (
  select
    item.isbn13,
    item.book_title,
    comparison.read_first_if,
    jsonb_build_object(
      'isbn13', item.isbn13,
      'title', item.book_title,
      'author', item.author,
      'publicationYear', item.publication_year,
      'genre', item.genre,
      'coverTheme', item.cover_theme,
      'bookCoverUrl', coalesce(item.book_cover_url, item.google_books_cover_url),
      'bookCoverPublisher', item.book_cover_publisher,
      'tmdbId', item.tmdb_id,
      'movieTitle', item.movie_title,
      'movieYear', item.release_year,
      'director', item.director,
      'moviePosterPath', item.movie_poster_path
    ) as pair_snapshot,
    row_number() over (order by item.book_title, item.isbn13) as pair_rank
  from public.find_catalogue_adaptations as item
  join public.adaptation_comparisons as comparison
    on comparison.isbn13 = item.isbn13
    and comparison.editorial_status = 'APPROVED'
  where item.publication_year is not null
    and item.release_year is not null
    and nullif(btrim(item.director), '') is not null
    and nullif(btrim(item.movie_poster_path), '') is not null
    and nullif(btrim(coalesce(item.book_cover_url, item.google_books_cover_url)), '') is not null
    and nullif(btrim(comparison.read_first_if), '') is not null
    and not exists (
      select 1
      from public.wall_snippets as snippet
      where snippet.isbn13 = item.isbn13
    )
  order by item.book_title, item.isbn13
  limit 10
),
available_slots as (
  select
    slot_start,
    row_number() over (order by slot_start desc) as slot_rank
  from (
    select public.current_wall_slot() - (series_value.slot_number * interval '30 minutes')
      as slot_start
    from generate_series(1, 100) as series_value(slot_number)
  ) as candidates
  where not exists (
    select 1
    from public.wall_snippets as snippet
    where snippet.slot_start = candidates.slot_start
  )
  order by slot_start desc
  limit 10
)
insert into public.wall_snippets (
  slot_start,
  isbn13,
  snippet_type,
  snippet_body,
  pair_snapshot,
  published_at
)
select
  slot.slot_start,
  pair.isbn13,
  'WHY_READ',
  pair.read_first_if,
  pair.pair_snapshot,
  slot.slot_start
from first_pairs as pair
join available_slots as slot on slot.slot_rank = pair.pair_rank
order by pair.pair_rank
on conflict (slot_start) do nothing;
