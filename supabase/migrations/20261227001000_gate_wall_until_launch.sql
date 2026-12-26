alter function public.publish_wall_slot(timestamptz)
  rename to publish_wall_slot_launch_ready;

revoke all on function public.publish_wall_slot_launch_ready(timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.publish_wall_slot(p_slot_start timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_slot_start < timestamptz '2026-12-28 00:00:00+00' then
    return;
  end if;

  perform public.publish_wall_slot_launch_ready(p_slot_start);
end;
$$;

revoke all on function public.publish_wall_slot(timestamptz)
  from public, anon, authenticated;
grant execute on function public.publish_wall_slot(timestamptz) to service_role;

comment on function public.publish_wall_slot(timestamptz) is
  'Launch-gated Wall publisher; scheduled additions begin at 2026-12-28 00:00 UTC.';

alter function public.get_wall_feed()
  rename to get_wall_feed_launch_ready;

revoke all on function public.get_wall_feed_launch_ready()
  from public, anon, authenticated, service_role;

create or replace function public.get_wall_feed()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if pg_catalog.clock_timestamp() < timestamptz '2026-12-28 00:00:00+00' then
    return jsonb_build_object(
      'slotStart', public.current_wall_slot(),
      'serverTime', pg_catalog.clock_timestamp(),
      'pairs', '[]'::jsonb
    );
  end if;

  return public.get_wall_feed_launch_ready();
end;
$$;

revoke all on function public.get_wall_feed() from public, anon;
grant execute on function public.get_wall_feed() to authenticated, service_role;

comment on function public.get_wall_feed() is
  'Returns the Wall after the 2026-12-28 UTC launch; returns an empty feed beforehand.';
