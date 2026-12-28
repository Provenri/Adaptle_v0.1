create or replace function public.get_wall_feed()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  result jsonb;
  pairs jsonb;
  pair jsonb;
  pair_count integer;
  pair_index integer;
begin
  if pg_catalog.clock_timestamp() < timestamptz '2026-12-28 00:00:00+00' then
    return jsonb_build_object(
      'slotStart', public.current_wall_slot(),
      'serverTime', pg_catalog.clock_timestamp(),
      'pairs', '[]'::jsonb
    );
  end if;

  result := public.get_wall_feed_launch_ready();
  pairs := coalesce(result -> 'pairs', '[]'::jsonb);

  for pair_index in 0 .. greatest(jsonb_array_length(pairs) - 1, -1) loop
    pair := pairs -> pair_index;
    select count(*)::integer
    into pair_count
    from public.library_recommendations as recommendation
    where recommendation.isbn13 = pair -> 'book' ->> 'isbn13'
      and recommendation.recommendation is not null;

    pair := jsonb_set(
      pair,
      '{recommendationCount}',
      to_jsonb(pair_count),
      true
    );
    pairs := jsonb_set(pairs, array[pair_index::text], pair, true);
  end loop;

  return jsonb_set(result, '{pairs}', pairs, true);
end;
$$;

revoke all on function public.get_wall_feed() from public, anon;
grant execute on function public.get_wall_feed() to authenticated, service_role;
