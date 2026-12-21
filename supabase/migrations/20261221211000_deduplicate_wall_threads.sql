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
        'moviePosterPath', item.movie_poster_path
      ) as pair_snapshot
    from public.find_catalogue_adaptations as item
    where item.publication_year is not null
      and item.release_year is not null
      and nullif(btrim(item.director), '') is not null
      and nullif(btrim(item.movie_poster_path), '') is not null
      and nullif(btrim(coalesce(item.book_cover_url, item.google_books_cover_url)), '') is not null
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
      choice.candidate_order
    from complete_pairs as pair
    join public.adaptation_comparisons as comparison
      on comparison.isbn13 = pair.isbn13
      and comparison.editorial_status = 'APPROVED'
    cross join lateral (
      values
        ('WHY_READ', comparison.read_first_if, 1),
        ('WHY_WATCH', comparison.watch_first_if, 2),
        ('MAIN_DIFFERENCE', comparison.one_line_verdict, 3)
    ) as choice(snippet_type, snippet_body, candidate_order)
    where nullif(btrim(choice.snippet_body), '') is not null
  ),
  connection_rows as (
    select
      pair.isbn13,
      connection.connection_detail as snippet_body,
      connection.connection_category,
      connection.mode as connection_mode,
      pair.pair_snapshot,
      partner.isbn13 as partner_isbn13,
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
        'moviePosterPath', partner.movie_poster_path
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

create or replace function public.wall_snippet_published(
  p_isbn13 text,
  p_snippet_type text,
  p_connection_mode text,
  p_partner_isbn13 text
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.wall_snippets as snippet
    where snippet.isbn13 = p_isbn13
      and snippet.snippet_type = p_snippet_type
      and (
        p_snippet_type <> 'COMMON_THREAD'
        or (
          snippet.partner_snapshot ->> 'isbn13' = p_partner_isbn13
          and snippet.connection_category = (
            select candidate.connection_category
            from public.wall_snippet_candidates() as candidate
            where candidate.isbn13 = p_isbn13
              and candidate.snippet_type = 'COMMON_THREAD'
              and candidate.connection_mode = p_connection_mode
              and candidate.partner_snapshot ->> 'isbn13' = p_partner_isbn13
            limit 1
          )
        )
      )
  );
$$;

revoke all on function public.wall_snippet_published(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.wall_snippet_published(text, text, text, text) to service_role;

with ranked as (
  select
    snippet.id,
    row_number() over (
      partition by
        snippet.isbn13,
        snippet.partner_snapshot ->> 'isbn13',
        snippet.connection_category
      order by
        case snippet.connection_mode when 'BOOK' then 0 else 1 end,
        snippet.published_at desc,
        snippet.slot_start desc
    ) as duplicate_rank
  from public.wall_snippets as snippet
  where snippet.snippet_type = 'COMMON_THREAD'
)
delete from public.wall_snippets as snippet
using ranked
where snippet.id = ranked.id
  and ranked.duplicate_rank > 1;
