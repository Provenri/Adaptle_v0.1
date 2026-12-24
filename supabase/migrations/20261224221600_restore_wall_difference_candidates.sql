create or replace function public.wall_snippet_candidates()
returns table (
  isbn13 text,
  snippet_type text,
  snippet_body text,
  connection_category text,
  connection_mode text,
  pair_snapshot jsonb,
  partner_snapshot jsonb,
  candidate_order integer
)
language sql
stable
set search_path = ''
as $$
  with complete_pairs as (
    select
      item.isbn13,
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
        'moviePosterPath', item.movie_poster_path,
        'storyPremise', item.story_premise,
        'premiseAvailable', item.premise_available
      ) as pair_snapshot
    from public.find_catalogue_adaptations as item
    where item.publication_year is not null
      and item.release_year is not null
      and nullif(btrim(item.director), '') is not null
      and nullif(btrim(item.movie_poster_path), '') is not null
      and nullif(btrim(coalesce(item.book_cover_url, item.google_books_cover_url)), '') is not null
      and nullif(btrim(item.story_premise), '') is not null
  ),
  comparison_candidates as (
    select
      pair.isbn13,
      choice.snippet_type,
      choice.snippet_body,
      null::text as connection_category,
      null::text as connection_mode,
      pair.pair_snapshot,
      null::jsonb as partner_snapshot,
      0 as candidate_order
    from complete_pairs as pair
    join public.adaptation_comparisons as comparison
      on comparison.isbn13 = pair.isbn13
      and comparison.editorial_status = 'APPROVED'
    cross join lateral (
      values
        ('WHY_READ', comparison.read_first_if),
        ('WHY_WATCH', comparison.watch_first_if),
        ('MAIN_DIFFERENCE', comparison.one_line_verdict)
    ) as choice(snippet_type, snippet_body)
    where nullif(btrim(choice.snippet_body), '') is not null
  ),
  difference_candidates as (
    select
      pair.isbn13,
      'SPECIFIC_DIFFERENCE'::text as snippet_type,
      difference.detail as snippet_body,
      difference.category as connection_category,
      null::text as connection_mode,
      pair.pair_snapshot,
      null::jsonb as partner_snapshot,
      4 + difference.position as candidate_order
    from complete_pairs as pair
    join public.adaptation_differences as difference
      on difference.isbn13 = pair.isbn13
      and difference.editorial_status = 'APPROVED'
    where nullif(btrim(difference.detail), '') is not null
  ),
  connection_rows as (
    select
      pair.isbn13,
      connection.connection_detail as snippet_body,
      connection.connection_category,
      connection.mode as connection_mode,
      pair.pair_snapshot,
      jsonb_build_object(
        'isbn13', partner.isbn13,
        'title', partner.book_title,
        'author', partner.author,
        'publicationYear', partner.publication_year,
        'genre', partner.genre,
        'coverTheme', partner.cover_theme,
        'bookCoverUrl', coalesce(partner.book_cover_url, partner.google_books_cover_url),
        'bookCoverPublisher', partner.book_cover_publisher,
        'tmdbId', partner.tmdb_id,
        'movieTitle', partner.movie_title,
        'movieYear', partner.release_year,
        'director', partner.director,
        'moviePosterPath', partner.movie_poster_path,
        'storyPremise', partner.story_premise,
        'premiseAvailable', partner.premise_available
      ) as partner_snapshot,
      10 + connection.rank * 2
        + case connection.mode when 'BOOK' then 0 else 1 end as candidate_order,
      row_number() over (
        partition by pair.isbn13, connection.partner_isbn13, connection.connection_category
        order by case connection.mode when 'BOOK' then 0 else 1 end, connection.rank
      ) as preferred_connection
    from complete_pairs as pair
    join public.book_connections as connection on connection.isbn13 = pair.isbn13
    join public.find_catalogue_adaptations as partner
      on partner.isbn13 = connection.partner_isbn13
    where nullif(btrim(connection.connection_detail), '') is not null
      and partner.publication_year is not null
      and partner.release_year is not null
      and nullif(btrim(partner.director), '') is not null
      and nullif(btrim(partner.movie_poster_path), '') is not null
      and nullif(btrim(coalesce(partner.book_cover_url, partner.google_books_cover_url)), '')
        is not null
      and nullif(btrim(partner.story_premise), '') is not null
  )
  select
    comparison_candidates.isbn13,
    comparison_candidates.snippet_type,
    comparison_candidates.snippet_body,
    comparison_candidates.connection_category,
    comparison_candidates.connection_mode,
    comparison_candidates.pair_snapshot,
    comparison_candidates.partner_snapshot,
    comparison_candidates.candidate_order
  from comparison_candidates

  union all

  select
    difference_candidates.isbn13,
    difference_candidates.snippet_type,
    difference_candidates.snippet_body,
    difference_candidates.connection_category,
    difference_candidates.connection_mode,
    difference_candidates.pair_snapshot,
    difference_candidates.partner_snapshot,
    difference_candidates.candidate_order
  from difference_candidates

  union all

  select
    connection_rows.isbn13,
    'COMMON_THREAD',
    connection_rows.snippet_body,
    connection_rows.connection_category,
    connection_rows.connection_mode,
    connection_rows.pair_snapshot,
    connection_rows.partner_snapshot,
    connection_rows.candidate_order
  from connection_rows
  where connection_rows.preferred_connection = 1;
$$;

revoke all on function public.wall_snippet_candidates() from public, anon, authenticated;
grant execute on function public.wall_snippet_candidates() to service_role;

comment on function public.wall_snippet_candidates() is
  'Reviewed Wall candidates across read, watch, takeaway, differences, and common threads.';
