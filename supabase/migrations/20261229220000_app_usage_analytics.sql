create table public.app_events (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  event_name text not null check (char_length(btrim(event_name)) between 1 and 80),
  properties jsonb not null default '{}'::jsonb
    check (jsonb_typeof(properties) = 'object'),
  app_version text,
  platform text,
  occurred_at timestamptz not null,
  received_at timestamptz not null default pg_catalog.clock_timestamp()
);

create index app_events_occurred_at_idx
  on public.app_events (occurred_at desc);
create index app_events_event_name_occurred_at_idx
  on public.app_events (event_name, occurred_at desc);
create index app_events_user_id_occurred_at_idx
  on public.app_events (user_id, occurred_at desc);

alter table public.app_events enable row level security;
revoke all on public.app_events from public, anon, authenticated;
grant select on public.app_events to service_role;

create or replace function public.track_app_event(
  p_event_id uuid,
  p_session_id uuid,
  p_event_name text,
  p_properties jsonb default '{}'::jsonb,
  p_app_version text default null,
  p_platform text default null,
  p_occurred_at timestamptz default pg_catalog.clock_timestamp()
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    raise exception 'An authenticated anonymous session is required';
  end if;
  if p_event_id is null or p_session_id is null then
    raise exception 'Event and session IDs are required';
  end if;
  if p_event_name is null or char_length(btrim(p_event_name)) < 1
    or char_length(p_event_name) > 80 then
    raise exception 'Invalid event name';
  end if;
  if p_properties is null or jsonb_typeof(p_properties) <> 'object' then
    raise exception 'Event properties must be a JSON object';
  end if;

  insert into public.app_events (
    event_id,
    user_id,
    session_id,
    event_name,
    properties,
    app_version,
    platform,
    occurred_at
  )
  values (
    p_event_id,
    v_user_id,
    p_session_id,
    btrim(p_event_name),
    p_properties,
    nullif(btrim(coalesce(p_app_version, '')), ''),
    nullif(btrim(coalesce(p_platform, '')), ''),
    p_occurred_at
  )
  on conflict (event_id) do nothing;

  return found;
end;
$$;

revoke all on function public.track_app_event(uuid, uuid, text, jsonb, text, text, timestamptz)
  from public, anon;
grant execute on function public.track_app_event(uuid, uuid, text, jsonb, text, text, timestamptz)
  to authenticated, service_role;

create or replace view public.analytics_daily_activity
with (security_invoker = false) as
select
  (occurred_at at time zone 'UTC')::date as activity_date,
  count(distinct user_id) as active_users,
  count(*) as event_count
from public.app_events
group by 1;

revoke all on public.analytics_daily_activity from public, anon, authenticated;
grant select on public.analytics_daily_activity to service_role;

create or replace view public.analytics_screen_views
with (security_invoker = false) as
select
  (occurred_at at time zone 'UTC')::date as activity_date,
  coalesce(properties ->> 'screen', 'unknown') as screen,
  count(*) as views,
  count(distinct user_id) as users
from public.app_events
where event_name = 'screen_viewed'
group by 1, 2;

revoke all on public.analytics_screen_views from public, anon, authenticated;
grant select on public.analytics_screen_views to service_role;

create or replace view public.analytics_puzzle_funnel
with (security_invoker = false) as
select
  (occurred_at at time zone 'UTC')::date as activity_date,
  coalesce(properties ->> 'mode', 'unknown') as mode,
  count(*) filter (where event_name = 'puzzle_started') as starts,
  count(*) filter (where event_name = 'puzzle_completed') as completions,
  count(*) filter (where event_name = 'puzzle_completed')::numeric
    / nullif(count(*) filter (where event_name = 'puzzle_started'), 0) as completion_rate
from public.app_events
where event_name in ('puzzle_started', 'puzzle_completed')
group by 1, 2;

revoke all on public.analytics_puzzle_funnel from public, anon, authenticated;
grant select on public.analytics_puzzle_funnel to service_role;

create or replace view public.analytics_recommendations
with (security_invoker = false) as
select
  recommendation,
  count(*) as recommendation_count,
  count(distinct user_id) as users
from public.library_recommendations
where recommendation is not null
group by recommendation;

revoke all on public.analytics_recommendations from public, anon, authenticated;
grant select on public.analytics_recommendations to service_role;

create or replace view public.analytics_library_activity
with (security_invoker = false) as
select
  (occurred_at at time zone 'UTC')::date as activity_date,
  properties ->> 'action' as action,
  count(*) as event_count,
  count(distinct user_id) as users
from public.app_events
where event_name in ('library_book_saved', 'library_book_removed')
group by 1, 2;

revoke all on public.analytics_library_activity from public, anon, authenticated;
grant select on public.analytics_library_activity to service_role;

create or replace view public.analytics_wall_engagement
with (security_invoker = false) as
select
  (occurred_at at time zone 'UTC')::date as activity_date,
  event_name,
  count(*) as event_count,
  count(distinct user_id) as users
from public.app_events
where event_name in (
  'wall_card_viewed',
  'wall_card_flipped',
  'wall_thread_opened',
  'wall_comparison_opened',
  'wall_premise_opened',
  'catalogue_searched'
)
group by 1, 2;

revoke all on public.analytics_wall_engagement from public, anon, authenticated;
grant select on public.analytics_wall_engagement to service_role;

comment on table public.app_events is
  'Privacy-conscious first-party usage events. Raw events are restricted to service_role and expire through scheduled retention.';

create extension if not exists pg_cron;

do $$
declare
  existing_job_id bigint;
begin
  for existing_job_id in
    select job.jobid
    from cron.job
    where jobname = 'adaptle-app-events-retention'
  loop
    perform cron.unschedule(existing_job_id);
  end loop;

  perform cron.schedule(
    'adaptle-app-events-retention',
    '30 3 * * *',
    'delete from public.app_events where occurred_at < pg_catalog.clock_timestamp() - interval ''180 days'';'
  );
end;
$$;
