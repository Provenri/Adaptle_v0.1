create table public.wall_snippets (
  id uuid primary key default gen_random_uuid(),
  slot_start timestamptz not null unique,
  isbn13 text not null references public.catalog_items (isbn13) on delete cascade,
  snippet_type text not null check (
    snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE', 'COMMON_THREAD')
  ),
  snippet_body text not null check (char_length(btrim(snippet_body)) between 3 and 240),
  connection_category text,
  connection_mode text check (connection_mode in ('BOOK', 'MOVIE')),
  pair_snapshot jsonb not null,
  partner_snapshot jsonb,
  published_at timestamptz not null,
  check (
    (snippet_type = 'COMMON_THREAD'
      and connection_category is not null
      and connection_mode is not null
      and partner_snapshot is not null)
    or
    (snippet_type <> 'COMMON_THREAD'
      and connection_category is null
      and connection_mode is null
      and partner_snapshot is null)
  )
);

create index wall_snippets_isbn13_published_at_idx
  on public.wall_snippets (isbn13, published_at desc);
create index wall_snippets_published_at_idx
  on public.wall_snippets (published_at desc);

alter table public.wall_snippets enable row level security;
revoke all on public.wall_snippets from public, anon, authenticated;
grant select, insert, update, delete on public.wall_snippets to service_role;

comment on table public.wall_snippets is
  'Shared, immutable Wall feed entries published once per UTC half-hour slot from reviewed catalogue copy.';

create function public.current_wall_slot()
returns timestamptz
language sql
stable
as $$
  select date_trunc('hour', now())
    + (floor(extract(minute from now()) / 30) * interval '30 minutes');
$$;

revoke all on function public.current_wall_slot() from public, anon;
grant execute on function public.current_wall_slot() to authenticated, service_role;

create function public.publish_wall_slot(p_slot_start timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  slot timestamptz := date_trunc('hour', p_slot_start)
    + (floor(extract(minute from p_slot_start) / 30) * interval '30 minutes');
  previous_isbn13 text;
begin
  if p_slot_start is distinct from slot then
    raise exception 'Wall slot must be aligned to a UTC half-hour boundary';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    681213,
    ((extract(epoch from slot)::bigint / 1800) & 2147483647)::integer
  );

  if exists (select 1 from public.wall_snippets where slot_start = slot) then
    return;
  end if;

  select snippet.isbn13 into previous_isbn13
  from public.wall_snippets as snippet
  where snippet.slot_start < slot
  order by snippet.slot_start desc
  limit 1;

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
      null::jsonb as partner_snapshot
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
  ),
  connection_candidates as (
    select
      pair.isbn13,
      'COMMON_THREAD'::text as snippet_type,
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
        'moviePosterPath', partner.movie_poster_path
      ) as partner_snapshot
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
  ),
  candidates as (
    select * from comparison_candidates
    union all
    select * from connection_candidates
  ),
  ranked as (
    select
      candidate.*,
      case when candidate.isbn13 = previous_isbn13 then 1 else 0 end as repeated_pair,
      exists (
        select 1
        from public.wall_snippets as snippet
        where snippet.isbn13 = candidate.isbn13
          and snippet.snippet_type = candidate.snippet_type
          and snippet.slot_start >= slot - interval '12 hours'
      ) as recently_used_type,
      md5(
        slot::text || ':' || candidate.isbn13 || ':' || candidate.snippet_type
          || ':' || coalesce(candidate.connection_mode, '')
          || ':' || coalesce(candidate.partner_snapshot ->> 'isbn13', '')
      ) as selection_hash
    from candidates as candidate
  )
  insert into public.wall_snippets (
    slot_start,
    isbn13,
    snippet_type,
    snippet_body,
    connection_category,
    connection_mode,
    pair_snapshot,
    partner_snapshot,
    published_at
  )
  select
    slot,
    ranked.isbn13,
    ranked.snippet_type,
    ranked.snippet_body,
    ranked.connection_category,
    ranked.connection_mode,
    ranked.pair_snapshot,
    ranked.partner_snapshot,
    slot
  from ranked
  order by
    ranked.repeated_pair,
    ranked.recently_used_type,
    ranked.selection_hash,
    ranked.isbn13,
    ranked.snippet_type
  limit 1
  on conflict (slot_start) do nothing;
end;
$$;

revoke all on function public.publish_wall_slot(timestamptz) from public, anon, authenticated;
grant execute on function public.publish_wall_slot(timestamptz) to service_role;

create function public.get_wall_feed()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  slot timestamptz := public.current_wall_slot();
  pairs jsonb;
begin
  perform public.publish_wall_slot(slot);

  with latest_per_pair as (
    select distinct on (snippet.isbn13)
      snippet.isbn13,
      snippet.pair_snapshot,
      snippet.published_at
    from public.wall_snippets as snippet
    order by snippet.isbn13, snippet.published_at desc, snippet.slot_start desc
  ),
  visible_pairs as (
    select latest.*
    from latest_per_pair as latest
    order by latest.published_at desc, latest.isbn13
    limit 20
  ),
  snippet_counts as (
    select snippet.isbn13, count(*) as total
    from public.wall_snippets as snippet
    join visible_pairs as pair on pair.isbn13 = snippet.isbn13
    group by snippet.isbn13
  ),
  snippets as (
    select
      snippet.isbn13,
      snippet.id,
      snippet.snippet_type,
      snippet.snippet_body,
      snippet.connection_category,
      snippet.connection_mode,
      snippet.partner_snapshot,
      snippet.published_at,
      row_number() over (
        partition by snippet.isbn13
        order by snippet.published_at desc, snippet.slot_start desc
      ) as snippet_rank
    from public.wall_snippets as snippet
    join visible_pairs as pair on pair.isbn13 = snippet.isbn13
  ),
  snippet_payload as (
    select
      snippet.isbn13,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', snippet.id,
            'type', snippet.snippet_type,
            'body', snippet.snippet_body,
            'publishedAt', snippet.published_at,
            'connectionCategory', snippet.connection_category,
            'connectionMode', snippet.connection_mode,
            'partner', snippet.partner_snapshot
          )
          order by snippet.snippet_rank
        ) filter (where snippet.snippet_rank <= 8),
        '[]'::jsonb
      ) as snippets
    from snippets as snippet
    group by snippet.isbn13
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'book', pair.pair_snapshot,
        'latestSnippetAt', pair.published_at,
        'snippets', payload.snippets,
        'hasMoreSnippets', counts.total > 8
      )
      order by pair.published_at desc, pair.isbn13
    ),
    '[]'::jsonb
  ) into pairs
  from visible_pairs as pair
  join snippet_payload as payload on payload.isbn13 = pair.isbn13
  join snippet_counts as counts on counts.isbn13 = pair.isbn13;

  return jsonb_build_object(
    'slotStart', slot,
    'serverTime', pg_catalog.clock_timestamp(),
    'pairs', pairs
  );
end;
$$;

revoke all on function public.get_wall_feed() from public, anon;
grant execute on function public.get_wall_feed() to authenticated, service_role;

comment on function public.get_wall_feed() is
  'Publishes one reviewed snippet for the current UTC half-hour slot and returns the newest Wall pairs and threads.';
