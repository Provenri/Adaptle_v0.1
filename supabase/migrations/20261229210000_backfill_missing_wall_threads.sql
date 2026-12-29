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
thread_candidates as (
  select
    latest.isbn13,
    latest.publication_cycle,
    latest.pair_snapshot,
    candidate.snippet_body,
    candidate.connection_category,
    candidate.connection_mode,
    candidate.partner_snapshot,
    row_number() over (
      partition by latest.isbn13
      order by candidate.candidate_order, candidate.partner_snapshot ->> 'isbn13'
    ) as thread_rank
  from latest_editorial_pairs as latest
  join public.wall_snippet_candidates() as candidate
    on candidate.isbn13 = latest.isbn13
  where candidate.snippet_type = 'COMMON_THREAD'
    and not exists (
      select 1
      from public.wall_snippets as published
      where published.isbn13 = latest.isbn13
        and published.publication_cycle = latest.publication_cycle
        and published.snippet_type = 'COMMON_THREAD'
    )
),
ranked_threads as (
  select *
  from thread_candidates
  where thread_rank = 1
),
repair_rows as (
  select
    ranked_threads.*,
    row_number() over (
      order by ranked_threads.isbn13
    ) as repair_rank
  from ranked_threads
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
  pg_catalog.clock_timestamp() + (repair_rows.repair_rank * interval '1 microsecond'),
  'SCHEDULED',
  repair_rows.publication_cycle,
  'ADDITION',
  repair_rows.isbn13,
  'COMMON_THREAD',
  repair_rows.snippet_body,
  repair_rows.connection_category,
  repair_rows.connection_mode,
  repair_rows.pair_snapshot,
  repair_rows.partner_snapshot,
  pg_catalog.clock_timestamp()
from repair_rows
on conflict (slot_start) do nothing;
