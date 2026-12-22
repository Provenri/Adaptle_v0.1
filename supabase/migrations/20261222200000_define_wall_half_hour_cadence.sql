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
  'Reviewed premise-complete Wall candidates for balanced pair introductions and single-snippet additions.';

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
  intro_slot boolean := mod(
    floor(extract(epoch from (
      date_trunc('hour', p_slot_start)
        + (floor(extract(minute from p_slot_start) / 30) * interval '30 minutes')
    )) / 1800)::bigint,
    2
  ) = 0;
begin
  if p_slot_start is distinct from slot then
    raise exception 'Wall slot must be aligned to a UTC half-hour boundary';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    681213,
    ((extract(epoch from slot)::bigint / 1800) & 2147483647)::integer
  );

  if exists (
    select 1
    from public.wall_snippets
    where slot_start >= slot
      and slot_start < slot + interval '1 minute'
      and publication_kind = 'SCHEDULED'
  ) then
    return;
  end if;

  with unpublished as (
    select candidate.*
    from public.wall_snippet_candidates() as candidate
    where not public.wall_snippet_candidate_published(
      candidate.isbn13,
      candidate.snippet_type,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.partner_snapshot ->> 'isbn13'
    )
      and (
        candidate.snippet_type in ('SPECIFIC_DIFFERENCE', 'COMMON_THREAD')
        or (
          candidate.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
          and not exists (
            select 1
            from public.wall_snippet_candidates() as specific
            where specific.isbn13 = candidate.isbn13
              and specific.snippet_type = 'SPECIFIC_DIFFERENCE'
          )
        )
      )
  ),
  eligible_introductions as (
    select candidate.isbn13
    from unpublished as candidate
    where not exists (
      select 1
      from public.wall_snippets as published
      where published.isbn13 = candidate.isbn13
    )
    group by candidate.isbn13
    having bool_or(candidate.snippet_type = 'COMMON_THREAD')
      and bool_or(candidate.snippet_type <> 'COMMON_THREAD')
  ),
  selected_introduction as (
    select eligible_introductions.isbn13
    from eligible_introductions
    where intro_slot
    order by md5(slot::text || ':' || eligible_introductions.isbn13)
    limit 1
  ),
  introduction_candidates as (
    select
      candidate.*,
      case
        when candidate.snippet_type = 'COMMON_THREAD' then 'THREAD'
        else 'COMPARISON'
      end as section,
      row_number() over (
        partition by
          case
            when candidate.snippet_type = 'COMMON_THREAD' then 'THREAD'
            else 'COMPARISON'
          end
        order by md5(
          slot::text || ':' || candidate.snippet_type || ':' ||
          coalesce(candidate.connection_category, '') || ':' ||
          coalesce(candidate.partner_snapshot ->> 'isbn13', '')
        )
      ) as section_rank
    from unpublished as candidate
    join selected_introduction on selected_introduction.isbn13 = candidate.isbn13
  ),
  introduction_rows as (
    select
      candidate.isbn13,
      candidate.snippet_type,
      candidate.snippet_body,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.pair_snapshot,
      candidate.partner_snapshot,
      case candidate.section when 'COMPARISON' then 1 else 2 end as bundle_position
    from introduction_candidates as candidate
    where candidate.section_rank = 1
  ),
  addition_row as (
    select
      candidate.isbn13,
      candidate.snippet_type,
      candidate.snippet_body,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.pair_snapshot,
      candidate.partner_snapshot,
      1 as bundle_position
    from unpublished as candidate
    where not intro_slot
      and exists (
        select 1
        from public.wall_snippets as published
        where published.isbn13 = candidate.isbn13
      )
    order by md5(
        slot::text || ':' || candidate.isbn13 || ':' || candidate.snippet_type || ':' ||
        coalesce(candidate.connection_category, '') || ':' ||
        coalesce(candidate.partner_snapshot ->> 'isbn13', '')
      )
    limit 1
  ),
  selected_rows as (
    select * from introduction_rows
    union all
    select * from addition_row
  )
  insert into public.wall_snippets (
    slot_start,
    publication_kind,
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
    slot + ((selected_rows.bundle_position - 1) * interval '1 microsecond'),
    'SCHEDULED',
    selected_rows.isbn13,
    selected_rows.snippet_type,
    selected_rows.snippet_body,
    selected_rows.connection_category,
    selected_rows.connection_mode,
    selected_rows.pair_snapshot,
    selected_rows.partner_snapshot,
    slot
  from selected_rows
  order by selected_rows.bundle_position
  on conflict (slot_start) do nothing;
end;
$$;

revoke all on function public.publish_wall_slot(timestamptz) from public, anon, authenticated;
grant execute on function public.publish_wall_slot(timestamptz) to service_role;

create or replace function public.refresh_wall_feed()
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.get_wall_feed();
$$;

revoke all on function public.refresh_wall_feed() from public, anon;
grant execute on function public.refresh_wall_feed() to authenticated, service_role;

comment on function public.publish_wall_slot(timestamptz) is
  'Alternates half-hour slots between a first-time pair introduction with Premise, Comparison, and Thread, and one snippet addition to an existing pair.';

comment on function public.refresh_wall_feed() is
  'Returns the scheduled Wall feed without consuming an extra pair or snippet outside the UTC half-hour cadence.';
