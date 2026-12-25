alter table public.wall_snippets
  add column publication_cycle integer,
  add column publication_event text
    check (publication_event in ('INTRODUCTION', 'ADDITION'));

with first_publication as (
  select snippet.isbn13, min(snippet.published_at) as published_at
  from public.wall_snippets as snippet
  group by snippet.isbn13
)
update public.wall_snippets as snippet
set
  publication_cycle = 1,
  publication_event = case
    when snippet.published_at = first_publication.published_at then 'INTRODUCTION'
    else 'ADDITION'
  end
from first_publication
where first_publication.isbn13 = snippet.isbn13;

alter table public.wall_snippets
  alter column publication_cycle set default 1,
  alter column publication_cycle set not null,
  alter column publication_event set default 'ADDITION',
  alter column publication_event set not null;

alter table public.wall_snippets
  add constraint wall_snippets_publication_cycle_check
  check (publication_cycle > 0);

create index wall_snippets_isbn_cycle_published_at_idx
  on public.wall_snippets (isbn13, publication_cycle, published_at desc);

comment on column public.wall_snippets.publication_cycle is
  'Monotonic editorial publication round for this catalogue pair; recycling starts a new cycle.';
comment on column public.wall_snippets.publication_event is
  'INTRODUCTION marks a two-snippet pair bundle; ADDITION marks later cycle content.';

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
    having bool_or(candidate.snippet_type = 'COMMON_THREAD')
      and bool_or(candidate.snippet_type <> 'COMMON_THREAD')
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
        when candidate.snippet_type = 'COMMON_THREAD' then 'THREAD'
        else 'COMPARISON'
      end as section,
      exists (
        select 1
        from public.wall_snippets as previous
        where previous.isbn13 = candidate.isbn13
          and previous.publication_cycle = selected.publication_cycle - 1
          and previous.snippet_type = candidate.snippet_type
          and previous.connection_category is not distinct from candidate.connection_category
          and previous.connection_mode is not distinct from candidate.connection_mode
          and (previous.partner_snapshot ->> 'isbn13')
            is not distinct from (candidate.partner_snapshot ->> 'isbn13')
      ) as used_previous_cycle
    from public.wall_snippet_candidates() as candidate
    join selected_introduction as selected on selected.isbn13 = candidate.isbn13
  ),
  introduction_candidates as (
    select
      candidate.*,
      row_number() over (
        partition by
          candidate.section
        order by
          candidate.used_previous_cycle,
          md5(
            slot::text || ':' || candidate.snippet_type || ':' ||
            coalesce(candidate.connection_category, '') || ':' ||
            coalesce(candidate.partner_snapshot ->> 'isbn13', '')
          )
      ) as section_rank
    from introduction_candidate_sections as candidate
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
      case candidate.section when 'COMPARISON' then 1 else 2 end as bundle_position
    from introduction_candidates as candidate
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
          and published.connection_category is not distinct from candidate.connection_category
          and published.connection_mode is not distinct from candidate.connection_mode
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
  'Publishes new pairs first, then recycles every eligible pair once per cycle using the four-slot introduction/addition cadence.';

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

  with latest_editorial_pairs as (
    select distinct on (snippet.isbn13)
      snippet.isbn13,
      snippet.publication_cycle,
      snippet.pair_snapshot,
      snippet.published_at,
      snippet.slot_start
    from public.wall_snippets as snippet
    order by snippet.isbn13, snippet.published_at desc, snippet.slot_start desc
  ),
  latest_user_shares as (
    select distinct on (share.isbn13)
      share.isbn13,
      share.pair_snapshot,
      share.shared_at
    from public.user_wall_shares as share
    order by share.isbn13, share.shared_at desc, share.id desc
  ),
  alias_rows as (
    select
      share.isbn13,
      share.shared_alias,
      max(share.shared_at) as last_shared_at
    from public.user_wall_shares as share
    group by share.isbn13, share.shared_alias
  ),
  share_groups as (
    select
      share.isbn13,
      share.pair_snapshot,
      share.shared_at as latest_shared_at,
      (
        select jsonb_agg(
          alias_row.shared_alias
          order by alias_row.last_shared_at desc, alias_row.shared_alias
        )
        from alias_rows as alias_row
        where alias_row.isbn13 = share.isbn13
      ) as shared_by_aliases
    from latest_user_shares as share
  ),
  canonical_pairs as (
    select
      coalesce(editorial.isbn13, users.isbn13) as isbn13,
      editorial.publication_cycle,
      coalesce(editorial.pair_snapshot, users.pair_snapshot) as pair_snapshot,
      case when editorial.isbn13 is not null then 'ADAPTLE' else 'USER' end as source,
      coalesce(users.shared_by_aliases, '[]'::jsonb) as shared_by_aliases,
      greatest(
        coalesce(editorial.published_at, users.latest_shared_at),
        coalesce(users.latest_shared_at, editorial.published_at)
      ) as latest_activity_at,
      editorial.slot_start
    from latest_editorial_pairs as editorial
    full join share_groups as users on users.isbn13 = editorial.isbn13
  ),
  visible_pairs as (
    select pair.*
    from canonical_pairs as pair
    order by pair.latest_activity_at desc, pair.slot_start desc nulls last, pair.isbn13
    limit 20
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
    join visible_pairs as pair
      on pair.isbn13 = snippet.isbn13
      and pair.publication_cycle = snippet.publication_cycle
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
      ) as snippets,
      count(*) as total
    from snippets as snippet
    group by snippet.isbn13
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', 'wall:' || pair.isbn13,
        'source', pair.source,
        'sharedByAliases', pair.shared_by_aliases,
        'book', pair.pair_snapshot,
        'latestSnippetAt', pair.latest_activity_at,
        'snippets', coalesce(payload.snippets, '[]'::jsonb),
        'hasMoreSnippets', coalesce(payload.total, 0) > 8
      )
      order by pair.latest_activity_at desc, pair.slot_start desc nulls last, pair.isbn13
    ),
    '[]'::jsonb
  ) into pairs
  from visible_pairs as pair
  left join snippet_payload as payload on payload.isbn13 = pair.isbn13;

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
  'Returns canonical Wall cards with aliases and only the latest editorial publication cycle per ISBN.';
