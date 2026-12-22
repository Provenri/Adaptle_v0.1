with legacy_rows as (
  select
    snippet.id,
    snippet.isbn13,
    row_number() over (
      partition by snippet.isbn13
      order by snippet.published_at desc, snippet.slot_start desc
    ) as legacy_rank
  from public.wall_snippets as snippet
  where snippet.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
),
unpublished_differences as (
  select
    candidate.*,
    row_number() over (
      partition by candidate.isbn13
      order by candidate.candidate_order, candidate.connection_category
    ) as difference_rank
  from public.wall_snippet_candidates() as candidate
  where candidate.snippet_type = 'SPECIFIC_DIFFERENCE'
    and not public.wall_snippet_candidate_published(
      candidate.isbn13,
      candidate.snippet_type,
      candidate.connection_category,
      candidate.connection_mode,
      candidate.partner_snapshot ->> 'isbn13'
    )
),
replacements as (
  select
    legacy_rows.id,
    unpublished_differences.*
  from legacy_rows
  join unpublished_differences
    on unpublished_differences.isbn13 = legacy_rows.isbn13
    and unpublished_differences.difference_rank = legacy_rows.legacy_rank
)
update public.wall_snippets as snippet
set
  snippet_type = replacements.snippet_type,
  snippet_body = replacements.snippet_body,
  connection_category = replacements.connection_category,
  connection_mode = replacements.connection_mode,
  pair_snapshot = replacements.pair_snapshot,
  partner_snapshot = replacements.partner_snapshot
from replacements
where snippet.id = replacements.id;

delete from public.wall_snippets as snippet
where snippet.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
  and exists (
    select 1
    from public.adaptation_differences as difference
    where difference.isbn13 = snippet.isbn13
      and difference.editorial_status = 'APPROVED'
  );

comment on table public.wall_snippets is
  'Immutable shared Wall feed entries; approved specific differences replace legacy comparison rows for enriched pairs.';
