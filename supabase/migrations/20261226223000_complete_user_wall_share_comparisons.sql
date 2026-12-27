create or replace function public.user_wall_introductory_snapshot(
  p_isbn13 text,
  p_published_at timestamptz,
  p_seed text
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ranked as (
    select
      candidate.*,
      case
        when candidate.snippet_type = 'COMMON_THREAD' then 'THREAD'
        else candidate.snippet_type
      end as section
    from public.wall_snippet_candidates() as candidate
    where candidate.isbn13 = p_isbn13
      and candidate.snippet_type in (
        'WHY_READ',
        'WHY_WATCH',
        'MAIN_DIFFERENCE',
        'COMMON_THREAD'
      )
  ),
  selected as (
    select
      ranked.*,
      row_number() over (
        partition by ranked.section
        order by md5(
          coalesce(p_seed, '') || ':' || ranked.snippet_type || ':' ||
          coalesce(ranked.connection_category, '') || ':' ||
          coalesce(ranked.connection_mode, '') || ':' ||
          coalesce(ranked.partner_snapshot ->> 'isbn13', '')
        )
      ) as section_rank
    from ranked
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', 'share:' || md5(
          coalesce(p_seed, '') || ':' || selected.snippet_type || ':' ||
          coalesce(selected.connection_category, '') || ':' ||
          coalesce(selected.connection_mode, '') || ':' ||
          coalesce(selected.partner_snapshot ->> 'isbn13', '')
        ),
        'type', selected.snippet_type,
        'body', selected.snippet_body,
        'publishedAt', p_published_at,
        'connectionCategory', selected.connection_category,
        'connectionMode', selected.connection_mode,
        'partner', selected.partner_snapshot
      )
      order by case selected.section
        when 'WHY_READ' then 1
        when 'WHY_WATCH' then 2
        when 'MAIN_DIFFERENCE' then 3
        else 4
      end
    ) filter (where selected.section_rank = 1),
    '[]'::jsonb
  )
  from selected;
$$;

revoke all on function public.user_wall_introductory_snapshot(text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.user_wall_introductory_snapshot(text, timestamptz, text)
  to service_role;

update public.user_wall_shares as share
set snippet_snapshot = public.user_wall_introductory_snapshot(
  share.isbn13,
  share.shared_at,
  share.id::text
);

comment on column public.user_wall_shares.snippet_snapshot is
  'Immutable Read first, Watch first, Adaptation takeaway, and Common Thread bundle captured when a user shares a pair.';

create or replace function public.share_wall_pair(p_isbn13 text, p_alias text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  normalized_alias text;
  share_id uuid;
  persisted_alias text;
  v_shared_at timestamptz;
  already_shared boolean := false;
  v_snapshot_time timestamptz := pg_catalog.statement_timestamp();
begin
  if actor_id is null then
    raise exception 'An authenticated guest is required to share to the Wall';
  end if;
  if p_isbn13 !~ '^[0-9]{13}$' then
    raise exception 'A valid catalogue ISBN is required';
  end if;
  if p_alias is null then
    raise exception 'Alias is required';
  end if;
  normalized_alias := btrim(pg_catalog.regexp_replace(p_alias, '[[:space:]]+', ' ', 'g'));
  if char_length(normalized_alias) not between 3 and 24
    or normalized_alias !~ '^[[:alnum:][:space:]''-]+$'
  then
    raise exception 'Alias must contain 3 to 24 letters, numbers, spaces, apostrophes, or hyphens';
  end if;
  if not exists (
    select 1 from public.user_library as saved
    where saved.user_id = actor_id and saved.isbn13 = p_isbn13
  ) then
    raise exception 'Save this pair to your Library before sharing it to the Wall';
  end if;

  insert into public.user_wall_shares (
    user_id, isbn13, shared_alias, pair_snapshot, snippet_snapshot, shared_at
  )
  select actor_id, item.isbn13, normalized_alias,
    jsonb_build_object(
      'isbn13', item.isbn13,
      'title', item.book_title,
      'author', item.author,
      'publicationYear', item.publication_year,
      'genre', item.genre,
      'coverTheme', item.cover_theme,
      'bookCoverUrl', coalesce(item.book_cover_url, item.google_books_cover_url),
      'bookCoverPublisher', item.book_cover_publisher,
      'tmdbId', item.tmdb_id,
      'movieTitle', item.movie_title,
      'movieYear', item.release_year,
      'director', item.director,
      'moviePosterPath', item.movie_poster_path,
      'storyPremise', item.story_premise,
      'premiseAvailable', item.premise_available
    ),
    intro.snippets, v_snapshot_time
  from public.find_catalogue_adaptations as item
  cross join lateral (
    select public.user_wall_introductory_snapshot(
      item.isbn13, v_snapshot_time, actor_id::text || ':' || p_isbn13
    ) as snippets
  ) as intro
  where item.isbn13 = p_isbn13
    and item.publication_year is not null
    and item.release_year is not null
    and nullif(btrim(item.director), '') is not null
    and nullif(btrim(item.movie_poster_path), '') is not null
    and nullif(btrim(coalesce(item.book_cover_url, item.google_books_cover_url)), '') is not null
    and item.premise_available
    and jsonb_array_length(intro.snippets) = 4
  on conflict (user_id, isbn13) do nothing
  returning id, shared_at into share_id, v_shared_at;

  if share_id is null then
    already_shared := true;
    select share.id, share.shared_alias, share.shared_at
    into share_id, persisted_alias, v_shared_at
    from public.user_wall_shares as share
    where share.user_id = actor_id and share.isbn13 = p_isbn13;
  else
    persisted_alias := normalized_alias;
  end if;

  if share_id is null then
    raise exception 'This catalogue pair needs Read first, Watch first, Adaptation takeaway, and Common Thread content before it can be shared';
  end if;

  return jsonb_build_object(
    'shareId', share_id,
    'sharedAt', v_shared_at,
    'sharedAlias', persisted_alias,
    'alreadyShared', already_shared
  );
end;
$$;

revoke all on function public.share_wall_pair(text, text) from public, anon;
grant execute on function public.share_wall_pair(text, text) to authenticated, service_role;

comment on function public.share_wall_pair(text, text) is
  'Shares one saved pair with immutable Read first, Watch first, Adaptation takeaway, and Common Thread content.';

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

revoke all on function public.get_wall_feed() from public, anon;
grant execute on function public.get_wall_feed() to authenticated, service_role;

comment on function public.get_wall_feed() is
  'Returns canonical Wall cards while hiding legacy user-only shares without a complete intro bundle.';
