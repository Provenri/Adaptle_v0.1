create or replace function public.current_wall_slot()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select date_trunc('hour', pg_catalog.clock_timestamp());
$$;

revoke all on function public.current_wall_slot() from public, anon;
grant execute on function public.current_wall_slot() to authenticated, service_role;

create or replace function public.publish_wall_slot(p_slot_start timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  slot timestamptz := date_trunc('hour', p_slot_start);
  intro_slot boolean := mod(
    floor(extract(epoch from (
      date_trunc('hour', p_slot_start)
    )) / 3600)::bigint,
    4
  ) = 0;
begin
  if p_slot_start is distinct from slot then
    raise exception 'Wall slot must be aligned to a UTC hour boundary';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    681213,
    ((extract(epoch from slot)::bigint / 3600) & 2147483647)::integer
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

  with eligible_pairs as (
    select candidate.isbn13
    from public.wall_snippet_candidates() as candidate
    group by candidate.isbn13
    having bool_or(candidate.snippet_type = 'WHY_READ')
      and bool_or(candidate.snippet_type = 'WHY_WATCH')
      and bool_or(candidate.snippet_type = 'MAIN_DIFFERENCE')
      and bool_or(candidate.snippet_type = 'COMMON_THREAD')
  ),
  cycle_state as (
    select greatest(coalesce(max(snippet.publication_cycle), 1), 1) as current_cycle
    from public.wall_snippets as snippet
  ),
  pair_state as (
    select
      pair.isbn13,
      not exists (
        select 1
        from public.wall_snippets as published
        where published.isbn13 = pair.isbn13
          and published.publication_event = 'INTRODUCTION'
      ) as never_introduced,
      exists (
        select 1
        from public.wall_snippets as published
        where published.isbn13 = pair.isbn13
          and published.publication_cycle = cycle.current_cycle
          and published.publication_event = 'INTRODUCTION'
      ) as introduced_current_cycle
    from eligible_pairs as pair
    cross join cycle_state as cycle
  ),
  target_cycle as (
    select
      case
        when exists (select 1 from pair_state where never_introduced)
          then cycle.current_cycle
        when exists (select 1 from pair_state where not introduced_current_cycle)
          then cycle.current_cycle
        else cycle.current_cycle + 1
      end as publication_cycle
    from cycle_state as cycle
  ),
  selected_introduction as (
    select pair.isbn13, target.publication_cycle
    from pair_state as pair
    cross join target_cycle as target
    cross join cycle_state as cycle
    where intro_slot
      and (
        (
          exists (select 1 from pair_state where never_introduced)
          and pair.never_introduced
        )
        or
        (
          not exists (select 1 from pair_state where never_introduced)
          and not exists (
            select 1
            from public.wall_snippets as published
            where published.isbn13 = pair.isbn13
              and published.publication_cycle = target.publication_cycle
              and published.publication_event = 'INTRODUCTION'
          )
        )
      )
    order by
      pair.never_introduced desc,
      md5(slot::text || ':' || pair.isbn13)
    limit 1
  ),
  introduction_candidate_sections as (
    select
      candidate.*,
      selected.publication_cycle,
      case
        when candidate.snippet_type = 'WHY_READ' then 1
        when candidate.snippet_type = 'WHY_WATCH' then 2
        when candidate.snippet_type = 'MAIN_DIFFERENCE' then 3
        else 4
      end as bundle_position,
      case when candidate.snippet_type = 'COMMON_THREAD' then
        row_number() over (
          partition by candidate.isbn13
          order by
            exists (
              select 1
              from public.wall_snippets as previous
              where previous.isbn13 = candidate.isbn13
                and previous.publication_cycle = selected.publication_cycle - 1
                and previous.snippet_type = candidate.snippet_type
                and previous.connection_category
                  is not distinct from candidate.connection_category
                and previous.connection_mode
                  is not distinct from candidate.connection_mode
                and (previous.partner_snapshot ->> 'isbn13')
                  is not distinct from (candidate.partner_snapshot ->> 'isbn13')
            ),
            md5(
              slot::text || ':' || candidate.snippet_type || ':' ||
              coalesce(candidate.connection_category, '') || ':' ||
              coalesce(candidate.partner_snapshot ->> 'isbn13', '')
            )
        )
      else 1
      end as section_rank
    from public.wall_snippet_candidates() as candidate
    join selected_introduction as selected on selected.isbn13 = candidate.isbn13
    where candidate.snippet_type in (
      'WHY_READ',
      'WHY_WATCH',
      'MAIN_DIFFERENCE',
      'COMMON_THREAD'
    )
  ),
  introduction_rows as (
    select
      candidate.isbn13,
      candidate.publication_cycle,
      'INTRODUCTION'::text as publication_event,
      candidate.snippet_type,
      candidate.snippet_body,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.pair_snapshot,
      candidate.partner_snapshot,
      candidate.bundle_position
    from introduction_candidate_sections as candidate
    where candidate.section_rank = 1
  ),
  addition_row as (
    select
      candidate.isbn13,
      cycle.current_cycle as publication_cycle,
      'ADDITION'::text as publication_event,
      candidate.snippet_type,
      candidate.snippet_body,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.pair_snapshot,
      candidate.partner_snapshot,
      1 as bundle_position
    from public.wall_snippet_candidates() as candidate
    cross join cycle_state as cycle
    where not intro_slot
      and candidate.snippet_type in ('SPECIFIC_DIFFERENCE', 'COMMON_THREAD')
      and exists (
        select 1
        from public.wall_snippets as published
        where published.isbn13 = candidate.isbn13
          and published.publication_cycle = cycle.current_cycle
          and published.publication_event = 'INTRODUCTION'
      )
      and not exists (
        select 1
        from public.wall_snippets as published
        where published.isbn13 = candidate.isbn13
          and published.publication_cycle = cycle.current_cycle
          and published.snippet_type = candidate.snippet_type
          and published.connection_category
            is not distinct from candidate.connection_category
          and published.connection_mode
            is not distinct from candidate.connection_mode
          and (published.partner_snapshot ->> 'isbn13')
            is not distinct from (candidate.partner_snapshot ->> 'isbn13')
      )
    order by
      md5(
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
    publication_cycle,
    publication_event,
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
    selected_rows.publication_cycle,
    selected_rows.publication_event,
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

revoke all on function public.publish_wall_slot(timestamptz)
  from public, anon, authenticated;
grant execute on function public.publish_wall_slot(timestamptz) to service_role;

comment on function public.current_wall_slot() is
  'Returns the current UTC hour used by the hourly Wall publication cadence.';

comment on function public.publish_wall_slot(timestamptz) is
  'Publishes on UTC hour boundaries: complete pair introductions plus randomized difference and Thread additions.';

do $$
declare
  existing_job_id bigint;
begin
  for existing_job_id in
    select job.jobid
    from cron.job as job
    where job.jobname in ('adaptle-wall-half-hour', 'adaptle-wall-hourly')
  loop
    perform cron.unschedule(existing_job_id);
  end loop;

  perform cron.schedule(
    'adaptle-wall-hourly',
    '0 * * * *',
    'select public.publish_wall_slot(public.current_wall_slot());'
  );
end;
$$;

comment on table public.wall_snippets is
  'Shared, immutable Wall entries published hourly from reviewed catalogue copy; scheduled introductions contain the complete base Comparison bundle and one Thread.';
