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
    select 1
    from public.wall_snippets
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
    where not public.wall_snippet_candidate_published(
      candidate.isbn13,
      candidate.snippet_type,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.partner_snapshot ->> 'isbn13'
    )
  ),
  selected_pair as (
    select ranked.isbn13
    from ranked
    order by
      ranked.repeated_pair,
      ranked.recently_used_type,
      ranked.selection_hash,
      ranked.isbn13,
      ranked.snippet_type,
      ranked.connection_category
    limit 1
  ),
  pairs_with_specific_differences as (
    select distinct candidate.isbn13
    from public.wall_snippet_candidates() as candidate
    where candidate.snippet_type = 'SPECIFIC_DIFFERENCE'
  ),
  section_candidates as (
    select
      ranked.*,
      case
        when ranked.snippet_type = 'COMMON_THREAD' then 'THREAD'
        else 'COMPARISON'
      end as section_type,
      row_number() over (
        partition by
          case
            when ranked.snippet_type = 'COMMON_THREAD' then 'THREAD'
            else 'COMPARISON'
          end
        order by ranked.candidate_order, ranked.selection_hash
      ) as section_rank
    from ranked
    join selected_pair on selected_pair.isbn13 = ranked.isbn13
    left join pairs_with_specific_differences as specific_pair
      on specific_pair.isbn13 = ranked.isbn13
    where ranked.snippet_type = 'COMMON_THREAD'
      or ranked.snippet_type = 'SPECIFIC_DIFFERENCE'
      or (
        specific_pair.isbn13 is null
        and ranked.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
      )
  ),
  section_bundle as (
    select section_candidates.*
    from section_candidates
    where section_candidates.section_rank = 1
  ),
  fallback as (
    select ranked.*
    from ranked
    join selected_pair on selected_pair.isbn13 = ranked.isbn13
    where not exists (select 1 from section_bundle)
    order by ranked.candidate_order, ranked.selection_hash
    limit 1
  ),
  selected_rows as (
    select
      bundle.*,
      row_number() over (
        order by
          case bundle.snippet_type
            when 'SPECIFIC_DIFFERENCE' then 0
            when 'COMMON_THREAD' then 1
            else 2
          end
      ) as bundle_position
    from (
      select
        section_bundle.isbn13,
        section_bundle.snippet_type,
        section_bundle.snippet_body,
        section_bundle.connection_category,
        section_bundle.connection_mode,
        section_bundle.pair_snapshot,
        section_bundle.partner_snapshot
      from section_bundle
      union all
      select
        fallback.isbn13,
        fallback.snippet_type,
        fallback.snippet_body,
        fallback.connection_category,
        fallback.connection_mode,
        fallback.pair_snapshot,
        fallback.partner_snapshot
      from fallback
    ) as bundle
  )
  insert into public.wall_snippets (
    slot_start, publication_kind, isbn13, snippet_type, snippet_body,
    connection_category, connection_mode, pair_snapshot, partner_snapshot, published_at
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
        select 1
        from public.wall_snippets as snippet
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
  ),
  selected_pair as (
    select ranked.isbn13
    from ranked
    order by
      ranked.existing_pair,
      ranked.repeated_pair,
      ranked.recently_used_type,
      ranked.selection_hash,
      ranked.isbn13,
      ranked.snippet_type,
      ranked.connection_category
    limit 1
  ),
  pairs_with_specific_differences as (
    select distinct candidate.isbn13
    from public.wall_snippet_candidates() as candidate
    where candidate.snippet_type = 'SPECIFIC_DIFFERENCE'
  ),
  section_candidates as (
    select
      ranked.*,
      case
        when ranked.snippet_type = 'COMMON_THREAD' then 'THREAD'
        else 'COMPARISON'
      end as section_type,
      row_number() over (
        partition by
          case
            when ranked.snippet_type = 'COMMON_THREAD' then 'THREAD'
            else 'COMPARISON'
          end
        order by ranked.candidate_order, ranked.selection_hash
      ) as section_rank
    from ranked
    join selected_pair on selected_pair.isbn13 = ranked.isbn13
    left join pairs_with_specific_differences as specific_pair
      on specific_pair.isbn13 = ranked.isbn13
    where ranked.snippet_type = 'COMMON_THREAD'
      or ranked.snippet_type = 'SPECIFIC_DIFFERENCE'
      or (
        specific_pair.isbn13 is null
        and ranked.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
      )
  ),
  section_bundle as (
    select section_candidates.*
    from section_candidates
    where section_candidates.section_rank = 1
  ),
  fallback as (
    select ranked.*
    from ranked
    join selected_pair on selected_pair.isbn13 = ranked.isbn13
    where not exists (select 1 from section_bundle)
    order by ranked.candidate_order, ranked.selection_hash
    limit 1
  ),
  selected_rows as (
    select
      bundle.*,
      row_number() over (
        order by
          case bundle.snippet_type
            when 'SPECIFIC_DIFFERENCE' then 0
            when 'COMMON_THREAD' then 1
            else 2
          end
      ) as bundle_position
    from (
      select
        section_bundle.isbn13,
        section_bundle.snippet_type,
        section_bundle.snippet_body,
        section_bundle.connection_category,
        section_bundle.connection_mode,
        section_bundle.pair_snapshot,
        section_bundle.partner_snapshot
      from section_bundle
      union all
      select
        fallback.isbn13,
        fallback.snippet_type,
        fallback.snippet_body,
        fallback.connection_category,
        fallback.connection_mode,
        fallback.pair_snapshot,
        fallback.partner_snapshot
      from fallback
    ) as bundle
  )
  insert into public.wall_snippets (
    slot_start, publication_kind, isbn13, snippet_type, snippet_body,
    connection_category, connection_mode, pair_snapshot, partner_snapshot, published_at
  )
  select
    v_published_at + ((selected_rows.bundle_position - 1) * interval '1 microsecond'),
    'MANUAL',
    selected_rows.isbn13,
    selected_rows.snippet_type,
    selected_rows.snippet_body,
    selected_rows.connection_category,
    selected_rows.connection_mode,
    selected_rows.pair_snapshot,
    selected_rows.partner_snapshot,
    v_published_at
  from selected_rows
  order by selected_rows.bundle_position;

  return public.get_wall_feed();
end;
$$;

revoke all on function public.refresh_wall_feed() from public, anon;
grant execute on function public.refresh_wall_feed() to authenticated, service_role;

comment on function public.publish_wall_slot(timestamptz) is
  'Publishes one pair update per UTC half-hour slot with one visible Comparison item and one Common Thread when available.';

comment on function public.refresh_wall_feed() is
  'Publishes one pair refresh immediately with one visible Comparison item and one Common Thread when available.';
