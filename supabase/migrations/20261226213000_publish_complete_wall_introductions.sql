with latest_introductions as (
  select distinct on (snippet.isbn13)
    snippet.isbn13,
    snippet.publication_cycle,
    snippet.slot_start as introduction_slot,
    snippet.pair_snapshot
  from public.wall_snippets as snippet
  where snippet.publication_event = 'INTRODUCTION'
  order by snippet.isbn13, snippet.publication_cycle desc, snippet.slot_start
),
introduction_base as (
  select
    introduction.isbn13,
    candidate.snippet_type,
    candidate.snippet_body,
    introduction.introduction_slot,
    introduction.publication_cycle,
    introduction.pair_snapshot,
    case candidate.snippet_type
      when 'WHY_READ' then 2
      when 'WHY_WATCH' then 3
      when 'MAIN_DIFFERENCE' then 4
    end as bundle_position
  from latest_introductions as introduction
  join public.wall_snippet_candidates() as candidate
    on candidate.isbn13 = introduction.isbn13
  where candidate.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
    and not exists (
      select 1
      from public.wall_snippets as published
      where published.isbn13 = introduction.isbn13
        and published.publication_cycle = introduction.publication_cycle
        and published.publication_event = 'INTRODUCTION'
        and published.snippet_type = candidate.snippet_type
    )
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
  introduction_base.introduction_slot
    + (introduction_base.bundle_position * interval '1 microsecond'),
  'SCHEDULED',
  introduction_base.publication_cycle,
  'INTRODUCTION',
  introduction_base.isbn13,
  introduction_base.snippet_type,
  introduction_base.snippet_body,
  null,
  null,
  introduction_base.pair_snapshot,
  null,
  introduction_base.introduction_slot
from introduction_base
where not exists (
  select 1
  from public.wall_snippets as existing
  where existing.slot_start = introduction_base.introduction_slot
    + (introduction_base.bundle_position * interval '1 microsecond')
)
order by introduction_base.isbn13, introduction_base.bundle_position;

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

revoke all on function public.publish_wall_slot(timestamptz) from public, anon, authenticated;
grant execute on function public.publish_wall_slot(timestamptz) to service_role;

comment on function public.publish_wall_slot(timestamptz) is
  'Publishes complete Read/Watch/Takeaway introductions plus one Thread, followed by randomized difference and Thread additions.';

comment on column public.wall_snippets.publication_event is
  'INTRODUCTION marks a complete base Comparison and Thread bundle; ADDITION marks a later single snippet.';
