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

  with latest_per_pair as (
    select distinct on (snippet.isbn13)
      snippet.isbn13,
      snippet.pair_snapshot,
      snippet.published_at,
      snippet.slot_start
    from public.wall_snippets as snippet
    order by snippet.isbn13, snippet.published_at desc, snippet.slot_start desc
  ),
  visible_pairs as (
    select latest.*
    from latest_per_pair as latest
    order by latest.published_at desc, latest.slot_start desc, latest.isbn13
    limit 20
  ),
  snippet_counts as (
    select snippet.isbn13, count(*) as total
    from public.wall_snippets as snippet
    join visible_pairs as pair on pair.isbn13 = snippet.isbn13
    group by snippet.isbn13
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
    join visible_pairs as pair on pair.isbn13 = snippet.isbn13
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
      ) as snippets
    from snippets as snippet
    group by snippet.isbn13
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'book', pair.pair_snapshot,
        'latestSnippetAt', pair.published_at,
        'snippets', payload.snippets,
        'hasMoreSnippets', counts.total > 8
      )
      order by pair.published_at desc, pair.slot_start desc, pair.isbn13
    ),
    '[]'::jsonb
  ) into pairs
  from visible_pairs as pair
  join snippet_payload as payload on payload.isbn13 = pair.isbn13
  join snippet_counts as counts on counts.isbn13 = pair.isbn13;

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
  'Publishes the current Wall slot and orders pairs by their latest snippet so updated pairs move to the top.';
