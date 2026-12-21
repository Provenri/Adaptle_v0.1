alter table public.wall_snippets
  add column publication_kind text not null default 'SCHEDULED'
  check (publication_kind in ('SCHEDULED', 'MANUAL'));

comment on column public.wall_snippets.publication_kind is
  'SCHEDULED rows follow the UTC half-hour cadence; MANUAL rows are requested by a pull-to-refresh action.';

create function public.refresh_wall_feed()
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
          || ':' || coalesce(candidate.connection_mode, '')
          || ':' || coalesce(candidate.partner_snapshot ->> 'isbn13', '')
      ) as selection_hash
    from public.wall_snippet_candidates() as candidate
    where not public.wall_snippet_published(
      candidate.isbn13,
      candidate.snippet_type,
      candidate.connection_mode,
      candidate.partner_snapshot ->> 'isbn13'
    )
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
    v_published_at,
    'MANUAL',
    ranked.isbn13,
    ranked.snippet_type,
    ranked.snippet_body,
    ranked.connection_category,
    ranked.connection_mode,
    ranked.pair_snapshot,
    ranked.partner_snapshot,
    v_published_at
  from ranked
  order by
    ranked.existing_pair,
    ranked.repeated_pair,
    ranked.recently_used_type,
    ranked.selection_hash,
    ranked.isbn13,
    ranked.snippet_type
  limit 1;

  return public.get_wall_feed();
end;
$$;

revoke all on function public.refresh_wall_feed() from public, anon;
grant execute on function public.refresh_wall_feed() to authenticated, service_role;

comment on function public.refresh_wall_feed() is
  'Publishes one previously unseen reviewed snippet immediately for a Wall pull-to-refresh, then returns the updated feed.';
