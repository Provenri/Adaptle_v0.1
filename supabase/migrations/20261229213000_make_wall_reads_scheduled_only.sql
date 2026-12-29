create or replace function public.get_wall_feed_launch_ready()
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
      share.snippet_snapshot,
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
      share.snippet_snapshot,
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
      coalesce(users.snippet_snapshot, '[]'::jsonb) as user_snippet_snapshot,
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
    where pair.source = 'ADAPTLE'
      or jsonb_array_length(pair.user_snippet_snapshot) = 4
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
      and pair.source = 'ADAPTLE'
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
        'snippets', case
          when pair.source = 'USER' then pair.user_snippet_snapshot
          else coalesce(payload.snippets, '[]'::jsonb)
        end,
        'hasMoreSnippets', case
          when pair.source = 'USER' then false
          else coalesce(payload.total, 0) > 8
        end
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

revoke all on function public.get_wall_feed_launch_ready()
  from public, anon, authenticated, service_role;
grant execute on function public.get_wall_feed_launch_ready()
  to service_role;

comment on function public.get_wall_feed_launch_ready() is
  'Read-only Wall feed implementation. Scheduled publication is exclusively owned by the hourly cron job.';
