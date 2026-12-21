-- Shared source of reviewed Wall snippet candidates, used by the live
-- half-hour publisher and by the one-off backfill below.
create function public.wall_snippet_candidates()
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
  )
  select
    pair.isbn13,
    choice.snippet_type,
    choice.snippet_body,
    null::text,
    null::text,
    pair.pair_snapshot,
    null::jsonb,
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

  union all

  select
    pair.isbn13,
    'COMMON_THREAD',
    connection.connection_detail,
    connection.connection_category,
    connection.mode,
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
    ),
    10 + connection.rank * 2 + case connection.mode when 'BOOK' then 0 else 1 end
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
      is not null;
$$;

revoke all on function public.wall_snippet_candidates() from public, anon, authenticated;
grant execute on function public.wall_snippet_candidates() to service_role;

-- A candidate is identified by its pair, type, and (for Common Threads) mode and partner.
create function public.wall_snippet_published(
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
      and coalesce(snippet.connection_mode, '') = coalesce(p_connection_mode, '')
      and coalesce(snippet.partner_snapshot ->> 'isbn13', '') = coalesce(p_partner_isbn13, '')
  );
$$;

revoke all on function public.wall_snippet_published(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.wall_snippet_published(text, text, text, text) to service_role;

create or replace function public.publish_wall_slot(p_slot_start timestamptz)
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

  with ranked as (
    select
      candidate.*,
      public.wall_snippet_published(
        candidate.isbn13,
        candidate.snippet_type,
        candidate.connection_mode,
        candidate.partner_snapshot ->> 'isbn13'
      ) as already_published,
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
    from public.wall_snippet_candidates() as candidate
  )
  insert into public.wall_snippets (
    slot_start, isbn13, snippet_type, snippet_body, connection_category,
    connection_mode, pair_snapshot, partner_snapshot, published_at
  )
  select
    slot, ranked.isbn13, ranked.snippet_type, ranked.snippet_body,
    ranked.connection_category, ranked.connection_mode, ranked.pair_snapshot,
    ranked.partner_snapshot, slot
  from ranked
  order by
    ranked.already_published,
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

-- A pair can have 3 comparison snippets plus up to 6 Common Threads.
create or replace function public.get_wall_feed()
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
        ) filter (where snippet.snippet_rank <= 12),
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
        'hasMoreSnippets', counts.total > 12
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

-- Backfill every remaining reviewed snippet for pairs already on the Wall.
-- Backfilled snippets use free half-hour slots older than anything already
-- published, so card order and each card's newest snippet are unchanged.
with wall_pairs as (
  select snippet.isbn13, max(snippet.published_at) as latest
  from public.wall_snippets as snippet
  group by snippet.isbn13
),
missing as (
  select
    candidate.*,
    row_number() over (
      order by pair.latest desc, candidate.isbn13, candidate.candidate_order
    ) as backfill_rank
  from public.wall_snippet_candidates() as candidate
  join wall_pairs as pair on pair.isbn13 = candidate.isbn13
  where not public.wall_snippet_published(
    candidate.isbn13,
    candidate.snippet_type,
    candidate.connection_mode,
    candidate.partner_snapshot ->> 'isbn13'
  )
),
oldest as (
  select coalesce(min(slot_start), public.current_wall_slot()) as slot_start
  from public.wall_snippets
),
slots as (
  select
    oldest.slot_start - (series.slot_number * interval '30 minutes') as slot_start,
    series.slot_number as backfill_rank
  from oldest
  cross join generate_series(1, (select count(*) from missing)) as series(slot_number)
)
insert into public.wall_snippets (
  slot_start, isbn13, snippet_type, snippet_body, connection_category,
  connection_mode, pair_snapshot, partner_snapshot, published_at
)
select
  slots.slot_start, missing.isbn13, missing.snippet_type, missing.snippet_body,
  missing.connection_category, missing.connection_mode, missing.pair_snapshot,
  missing.partner_snapshot, slots.slot_start
from missing
join slots on slots.backfill_rank = missing.backfill_rank
on conflict (slot_start) do nothing;
