create table public.adaptation_differences (
  isbn13 text not null references public.catalog_items (isbn13) on delete cascade,
  position smallint not null check (position between 1 and 3),
  category text not null check (
    category in ('CHARACTER', 'PLOT', 'ENDING', 'SETTING', 'TIMELINE', 'TONE', 'SUBPLOT')
  ),
  detail text not null check (char_length(btrim(detail)) between 20 and 180),
  editorial_status text not null default 'DRAFT' check (
    editorial_status in ('DRAFT', 'APPROVED', 'REJECTED')
  ),
  book_source text,
  movie_source text,
  sources_retrieved_at timestamptz,
  content_version integer not null default 1 check (content_version > 0),
  generated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  primary key (isbn13, position),
  unique (isbn13, category),
  check (editorial_status <> 'APPROVED' or reviewed_at is not null)
);

alter table public.adaptation_differences enable row level security;
revoke all on public.adaptation_differences from public, anon, authenticated;
grant select on public.adaptation_differences to authenticated;
grant select, insert, update, delete on public.adaptation_differences to service_role;

create policy "approved adaptation differences are readable"
  on public.adaptation_differences
  for select to authenticated
  using (editorial_status = 'APPROVED');

comment on table public.adaptation_differences is
  'Reviewed, spoiler-aware concrete book-versus-film differences; clients receive approved rows only.';

alter table public.wall_snippets
  drop constraint wall_snippets_snippet_type_check,
  add constraint wall_snippets_snippet_type_check
    check (
      snippet_type in (
        'WHY_READ',
        'WHY_WATCH',
        'MAIN_DIFFERENCE',
        'SPECIFIC_DIFFERENCE',
        'COMMON_THREAD'
      )
    );

alter table public.wall_snippets
  drop constraint wall_snippets_check,
  add constraint wall_snippets_check
    check (
      (snippet_type = 'COMMON_THREAD'
        and connection_category is not null
        and connection_mode is not null
        and partner_snapshot is not null)
      or
      (snippet_type = 'SPECIFIC_DIFFERENCE'
        and connection_category is not null
        and connection_mode is null
        and partner_snapshot is null)
      or
      (snippet_type not in ('COMMON_THREAD', 'SPECIFIC_DIFFERENCE')
        and connection_category is null
        and connection_mode is null
        and partner_snapshot is null)
    );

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

create function public.wall_snippet_candidate_published(
  p_isbn13 text,
  p_snippet_type text,
  p_connection_category text,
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
      and coalesce(snippet.connection_category, '') = coalesce(p_connection_category, '')
      and coalesce(snippet.connection_mode, '') = coalesce(p_connection_mode, '')
      and coalesce(snippet.partner_snapshot ->> 'isbn13', '') = coalesce(p_partner_isbn13, '')
  );
$$;

revoke all on function public.wall_snippet_candidate_published(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.wall_snippet_candidate_published(text, text, text, text, text)
  to service_role;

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
  if exists (
    select 1 from public.wall_snippets
    where slot_start = slot and publication_kind = 'SCHEDULED'
  ) then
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
      public.wall_snippet_candidate_published(
        candidate.isbn13,
        candidate.snippet_type,
        candidate.connection_category,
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
          || ':' || coalesce(candidate.connection_category, '')
          || ':' || coalesce(candidate.connection_mode, '')
          || ':' || coalesce(candidate.partner_snapshot ->> 'isbn13', '')
      ) as selection_hash
    from public.wall_snippet_candidates() as candidate
  )
  insert into public.wall_snippets (
    slot_start, publication_kind, isbn13, snippet_type, snippet_body,
    connection_category, connection_mode, pair_snapshot, partner_snapshot, published_at
  )
  select
    slot, 'SCHEDULED', ranked.isbn13, ranked.snippet_type, ranked.snippet_body,
    ranked.connection_category, ranked.connection_mode, ranked.pair_snapshot,
    ranked.partner_snapshot, slot
  from ranked
  order by
    ranked.already_published,
    ranked.repeated_pair,
    ranked.recently_used_type,
    ranked.selection_hash,
    ranked.isbn13,
    ranked.snippet_type,
    ranked.connection_category
  limit 1
  on conflict (slot_start) do nothing;
end;
$$;

revoke all on function public.publish_wall_slot(timestamptz) from public, anon, authenticated;
grant execute on function public.publish_wall_slot(timestamptz) to service_role;

create or replace function public.refresh_wall_feed()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_published_at timestamptz := pg_catalog.clock_timestamp();
  previous_isbn13 text;
begin
  perform pg_catalog.pg_advisory_xact_lock(681214);
  select snippet.isbn13 into previous_isbn13
  from public.wall_snippets as snippet
  order by snippet.published_at desc, snippet.slot_start desc
  limit 1;

  with ranked as (
    select
      candidate.*,
      exists (
        select 1 from public.wall_snippets as snippet
        where snippet.isbn13 = candidate.isbn13
      ) as existing_pair,
      case when candidate.isbn13 = previous_isbn13 then 1 else 0 end as repeated_pair,
      exists (
        select 1
        from public.wall_snippets as snippet
        where snippet.isbn13 = candidate.isbn13
          and snippet.snippet_type = candidate.snippet_type
          and snippet.slot_start >= v_published_at - interval '6 hours'
      ) as recently_used_type,
      md5(
        v_published_at::text || ':' || candidate.isbn13 || ':' || candidate.snippet_type
          || ':' || coalesce(candidate.connection_category, '')
          || ':' || coalesce(candidate.connection_mode, '')
          || ':' || coalesce(candidate.partner_snapshot ->> 'isbn13', '')
      ) as selection_hash
    from public.wall_snippet_candidates() as candidate
    where not public.wall_snippet_candidate_published(
      candidate.isbn13,
      candidate.snippet_type,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.partner_snapshot ->> 'isbn13'
    )
  )
  insert into public.wall_snippets (
    slot_start, publication_kind, isbn13, snippet_type, snippet_body,
    connection_category, connection_mode, pair_snapshot, partner_snapshot, published_at
  )
  select
    v_published_at, 'MANUAL', ranked.isbn13, ranked.snippet_type, ranked.snippet_body,
    ranked.connection_category, ranked.connection_mode, ranked.pair_snapshot,
    ranked.partner_snapshot, v_published_at
  from ranked
  order by
    ranked.existing_pair,
    ranked.repeated_pair,
    ranked.recently_used_type,
    ranked.selection_hash,
    ranked.isbn13,
    ranked.snippet_type,
    ranked.connection_category
  limit 1;

  return public.get_wall_feed();
end;
$$;

revoke all on function public.refresh_wall_feed() from public, anon;
grant execute on function public.refresh_wall_feed() to authenticated, service_role;
