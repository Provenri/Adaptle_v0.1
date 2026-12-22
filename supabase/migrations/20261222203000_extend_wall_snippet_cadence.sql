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
    4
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

comment on function public.publish_wall_slot(timestamptz) is
  'Uses four-slot cycles: one first-time pair introduction followed by three single-snippet additions.';
