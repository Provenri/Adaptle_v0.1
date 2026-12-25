create table public.user_wall_shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  isbn13 text not null references public.catalog_items (isbn13) on delete cascade,
  shared_alias text not null check (
    char_length(shared_alias) between 3 and 24
    and shared_alias = btrim(shared_alias)
    and shared_alias ~ '^[[:alnum:][:space:]''-]+$'
  ),
  pair_snapshot jsonb not null,
  shared_at timestamptz not null default pg_catalog.clock_timestamp(),
  unique (user_id, isbn13)
);

create index user_wall_shares_shared_at_idx
  on public.user_wall_shares (shared_at desc, id desc);
create index user_wall_shares_isbn13_idx
  on public.user_wall_shares (isbn13);

alter table public.user_wall_shares enable row level security;
revoke all on public.user_wall_shares from public, anon, authenticated;
grant select, insert, update, delete on public.user_wall_shares to service_role;

comment on table public.user_wall_shares is
  'Immutable public Wall shares attributed by an alias snapshot; each anonymous account may share an ISBN once.';

create function public.share_wall_pair(p_isbn13 text, p_alias text)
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
    select 1
    from public.user_library as saved
    where saved.user_id = actor_id and saved.isbn13 = p_isbn13
  ) then
    raise exception 'Save this pair to your Library before sharing it to the Wall';
  end if;

  insert into public.user_wall_shares (
    user_id,
    isbn13,
    shared_alias,
    pair_snapshot
  )
  select
    actor_id,
    item.isbn13,
    normalized_alias,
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
    )
  from public.find_catalogue_adaptations as item
  where item.isbn13 = p_isbn13
    and item.publication_year is not null
    and item.release_year is not null
    and nullif(btrim(item.director), '') is not null
    and nullif(btrim(item.movie_poster_path), '') is not null
    and nullif(btrim(coalesce(item.book_cover_url, item.google_books_cover_url)), '') is not null
    and item.premise_available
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
    raise exception 'This catalogue pair is not complete enough to share to the Wall';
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
  'Shares one saved catalogue pair once per anonymous user, using the supplied alias as a public immutable snapshot.';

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
  post_candidates as (
    select
      'adaptle:' || latest.isbn13 as post_id,
      'ADAPTLE'::text as source,
      null::text as shared_by_alias,
      latest.isbn13,
      latest.pair_snapshot,
      latest.published_at as posted_at,
      latest.slot_start
    from latest_per_pair as latest

    union all

    select
      'user:' || share.id::text as post_id,
      'USER'::text as source,
      share.shared_alias as shared_by_alias,
      share.isbn13,
      share.pair_snapshot,
      share.shared_at as posted_at,
      null::timestamptz as slot_start
    from public.user_wall_shares as share
  ),
  visible_posts as (
    select post.*
    from post_candidates as post
    order by post.posted_at desc, post.slot_start desc nulls last, post.post_id
    limit 20
  ),
  visible_isbns as (
    select distinct post.isbn13
    from visible_posts as post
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
    join visible_isbns as visible on visible.isbn13 = snippet.isbn13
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
        'id', post.post_id,
        'source', post.source,
        'sharedByAlias', post.shared_by_alias,
        'book', post.pair_snapshot,
        'latestSnippetAt', post.posted_at,
        'snippets', coalesce(payload.snippets, '[]'::jsonb),
        'hasMoreSnippets', coalesce(payload.total, 0) > 8
      )
      order by post.posted_at desc, post.slot_start desc nulls last, post.post_id
    ),
    '[]'::jsonb
  ) into pairs
  from visible_posts as post
  left join snippet_payload as payload on payload.isbn13 = post.isbn13;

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
  'Returns the newest Adaptle editorial cards and one-per-user public catalogue shares, ordered by publication time.';
