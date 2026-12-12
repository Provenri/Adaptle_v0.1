-- Library Common Threads: each catalogue book stores up to three reviewed
-- connections per mode. BOOK connections pair the source books, MOVIE
-- connections pair the screen adaptations. Players read them only through
-- get_book_connections, which hides unpublished books and future daily bonus
-- pairs so Library threads never spoil a daily puzzle.
create table public.book_connections (
  isbn13 text not null references public.catalog_items (isbn13) on delete cascade,
  mode text not null check (mode in ('BOOK', 'MOVIE')),
  rank smallint not null check (rank between 1 and 3),
  partner_isbn13 text not null references public.catalog_items (isbn13) on delete cascade,
  connection_category text not null check (connection_category in (
    'The Setting', 'The Plot', 'The Characters', 'The Director', 'The Author'
  )),
  connection_detail text not null check (char_length(btrim(connection_detail)) between 3 and 80),
  created_at timestamptz not null default now(),
  primary key (isbn13, mode, rank),
  unique (isbn13, mode, partner_isbn13),
  check (isbn13 <> partner_isbn13)
);

create index book_connections_partner_idx on public.book_connections (partner_isbn13);

alter table public.book_connections enable row level security;

revoke all on public.book_connections from public, anon, authenticated;
grant select, insert, update, delete on public.book_connections to service_role;

comment on table public.book_connections is
  'Library Common Threads: up to three ranked BOOK and MOVIE connections per catalogue book, read through get_book_connections.';

create function public.get_book_connections(p_isbn13 text)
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
  select distinct on (connection.mode)
    connection.mode, connection.connection_category, connection.connection_detail,
    partner.isbn13, partner.book_title, partner.author, partner.publication_year,
    partner.genre, partner.cover_theme, partner.book_cover_url, partner.book_cover_publisher,
    partner.google_books_cover_url, partner.tmdb_id, partner.movie_title,
    partner.release_year, partner.director, partner.movie_poster_path,
    partner.lead_actors, partner.lead_characters, partner.lead_profile_paths,
    partner.lead_actor_genders, partner.setting_hint, partner.character_hint,
    partner.story_premise, partner.premise_short, partner.premise_decoys,
    partner.premise_keywords
  from public.book_connections as connection
  join public.catalog_items as source on source.isbn13 = connection.isbn13
  join public.discoverable_adaptations as partner on partner.isbn13 = connection.partner_isbn13
  where connection.isbn13 = p_isbn13
    and (source.scheduled_date is null or source.scheduled_date <= public.current_puzzle_date())
    and not exists (
      select 1
      from public.common_thread_pairs as bonus
      where bonus.scheduled_date > public.current_puzzle_date()
        and least(bonus.item_a_isbn13, bonus.item_b_isbn13) = least(connection.isbn13, connection.partner_isbn13)
        and greatest(bonus.item_a_isbn13, bonus.item_b_isbn13) = greatest(connection.isbn13, connection.partner_isbn13)
    )
  order by connection.mode, connection.rank;
$$;

revoke all on function public.get_book_connections(text) from public, anon;
grant execute on function public.get_book_connections(text) to authenticated, service_role;

comment on function public.get_book_connections(text) is
  'Returns the best visible BOOK and MOVIE Common Thread for a published catalogue book, with partner details.';
