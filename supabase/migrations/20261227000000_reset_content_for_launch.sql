do $$
declare
  launch_date constant date := date '2026-12-28';
  launch_slot constant timestamptz := timestamptz '2026-12-28 00:00:00+00';
  earliest_date date;
  date_offset integer;
  launch_pairs integer := 20;
  launch_rows_count integer;
  launch_pair_count integer;
  incomplete_launch_pairs integer;
begin
  select min(scheduled_date)
  into earliest_date
  from public.catalog_items
  where scheduled_date is not null;

  if earliest_date is null then
    raise exception 'Launch reset requires an existing scheduled catalogue';
  end if;
  if earliest_date >= launch_date then
    raise exception 'Launch reset was already applied or the schedule starts after launch';
  end if;

  if exists (
    select 1
    from public.catalog_items
    group by scheduled_date
    having scheduled_date is not null and count(*) <> 5
  ) then
    raise exception 'Cannot reset launch until every scheduled date has exactly five books';
  end if;
  if exists (
    select 1
    from (
      select scheduled_date
      from public.catalog_items
      where scheduled_date is not null
      group by scheduled_date
    ) as catalogue_day
    where (
      select count(*)
      from public.common_thread_pairs as thread
      where thread.scheduled_date = catalogue_day.scheduled_date
    ) <> 1
  ) then
    raise exception 'Cannot reset launch until every puzzle date has one Common Thread';
  end if;

  date_offset := launch_date - earliest_date;
  update public.catalog_items
  set scheduled_date = scheduled_date + date_offset
  where scheduled_date is not null;

  create temporary table launch_thread_dates on commit drop as
  select id, scheduled_date + date_offset as scheduled_date
  from public.common_thread_pairs
  where scheduled_date is not null;

  update public.common_thread_pairs
  set scheduled_date = null
  where scheduled_date is not null;

  update public.common_thread_pairs as thread
  set scheduled_date = launch_thread.scheduled_date
  from launch_thread_dates as launch_thread
  where thread.id = launch_thread.id;

  delete from public.wall_snippets
  where published_at < launch_slot;

  delete from public.user_wall_shares
  where shared_at < launch_slot;

  delete from public.daily_scores
  where puzzle_date < launch_date;

  delete from public.practice_scores
  where completed_at < launch_slot;

  with eligible_pairs as (
    select candidate.isbn13
    from public.wall_snippet_candidates() as candidate
    group by candidate.isbn13
    having bool_or(candidate.snippet_type = 'WHY_READ')
      and bool_or(candidate.snippet_type = 'WHY_WATCH')
      and bool_or(candidate.snippet_type = 'MAIN_DIFFERENCE')
      and bool_or(candidate.snippet_type = 'COMMON_THREAD')
    order by md5('adaptle-launch:' || candidate.isbn13)
    limit launch_pairs
  ),
  selected_candidates as (
    select
      candidate.*,
      case candidate.snippet_type
        when 'WHY_READ' then 1
        when 'WHY_WATCH' then 2
        when 'MAIN_DIFFERENCE' then 3
        else 4
      end as bundle_position,
      row_number() over (
        partition by candidate.isbn13, candidate.snippet_type
        order by md5(
            'adaptle-launch:' || candidate.snippet_type || ':' ||
            coalesce(candidate.connection_category, '') || ':' ||
            coalesce(candidate.connection_mode, '') || ':' ||
            coalesce(candidate.partner_snapshot ->> 'isbn13', '')
        )
      ) as candidate_rank
    from eligible_pairs as pair
    join public.wall_snippet_candidates() as candidate
      on candidate.isbn13 = pair.isbn13
    where candidate.snippet_type in (
      'WHY_READ',
      'WHY_WATCH',
      'MAIN_DIFFERENCE',
      'COMMON_THREAD'
    )
  ),
  launch_rows as (
    select candidate.*
    from selected_candidates as candidate
    where candidate.candidate_rank = 1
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
    launch_slot + (
      row_number() over (
        order by launch_rows.isbn13, launch_rows.bundle_position
      ) - 1
    ) * interval '1 microsecond',
    'SCHEDULED',
    1,
    'INTRODUCTION',
    launch_rows.isbn13,
    launch_rows.snippet_type,
    launch_rows.snippet_body,
    launch_rows.connection_category,
    launch_rows.connection_mode,
    launch_rows.pair_snapshot,
    launch_rows.partner_snapshot,
    launch_slot
  from launch_rows;

  select count(*)
  into launch_rows_count
  from public.wall_snippets
  where published_at = launch_slot
    and publication_event = 'INTRODUCTION';
  select
    count(distinct isbn13),
    count(*) filter (where snippet_types <> 4)
  into launch_pair_count, incomplete_launch_pairs
  from (
    select
      snippet.isbn13,
      count(distinct snippet.snippet_type) as snippet_types
    from public.wall_snippets as snippet
    where snippet.published_at = launch_slot
      and snippet.publication_event = 'INTRODUCTION'
    group by snippet.isbn13
  ) as launch_pair;
  if launch_pair_count < 12
    or launch_pair_count > launch_pairs
    or incomplete_launch_pairs > 0
    or launch_rows_count <> launch_pair_count * 4
  then
    raise exception
      'Launch reset produced % pairs and % rows with % incomplete pairs',
      launch_pair_count,
      launch_rows_count,
      incomplete_launch_pairs;
  end if;
  if (
    select min(scheduled_date)
    from public.catalog_items
    where scheduled_date is not null
  ) <> launch_date then
    raise exception 'Catalogue schedule does not begin on the launch date';
  end if;
end;
$$;

comment on table public.wall_snippets is
  'Immutable shared Wall entries. Launch cycle begins on 2026-12-28 with complete base Comparison and Thread bundles, then hourly additions.';
