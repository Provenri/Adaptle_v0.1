-- Keep get_book_connections unchanged for older clients.
create function public.get_unified_book_connections(p_isbn13 text)
returns table (
  mode text, connection_category text, connection_detail text,
  isbn13 text, book_title text, author text, publication_year integer,
  genre text, cover_theme text, book_cover_url text, book_cover_publisher text,
  google_books_cover_url text, tmdb_id integer, movie_title text,
  release_year integer, director text, movie_poster_path text,
  lead_actors jsonb, lead_characters jsonb, lead_profile_paths jsonb,
  lead_actor_genders jsonb, setting_hint text, character_hint text,
  story_premise text, premise_short text, premise_decoys text[],
  premise_keywords text[]
)
language sql
stable
security definer
set search_path = public
as $$
  with ranked as (
    select connection.*,
      row_number() over (
        partition by connection.partner_isbn13
        order by connection.rank, case connection.mode when 'BOOK' then 0 else 1 end
      ) as partner_choice
    from public.book_connections as connection
    where connection.isbn13 = p_isbn13
  )
  select connection.mode, connection.connection_category, connection.connection_detail,
    partner.isbn13, partner.book_title, partner.author, partner.publication_year,
    partner.genre, partner.cover_theme, partner.book_cover_url, partner.book_cover_publisher,
    partner.google_books_cover_url, partner.tmdb_id, partner.movie_title,
    partner.release_year, partner.director, partner.movie_poster_path,
    partner.lead_actors, partner.lead_characters, partner.lead_profile_paths,
    partner.lead_actor_genders, partner.setting_hint, partner.character_hint,
    partner.story_premise, partner.premise_short, partner.premise_decoys,
    partner.premise_keywords
  from ranked as connection
  join public.find_catalogue_adaptations as partner on partner.isbn13 = connection.partner_isbn13
  where connection.partner_choice = 1
  order by connection.rank, case connection.mode when 'BOOK' then 0 else 1 end, partner.isbn13;
$$;

revoke all on function public.get_unified_book_connections(text) from public, anon;
grant execute on function public.get_unified_book_connections(text) to authenticated, service_role;

comment on function public.get_unified_book_connections(text) is
  'Returns distinct ranked Library Common Thread partners with the source mode of each connection.';
