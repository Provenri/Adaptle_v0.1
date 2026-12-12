create table public.daily_discovery_snapshots (
  pick_date date primary key,
  picks jsonb not null check (
    jsonb_typeof(picks) = 'array' and jsonb_array_length(picks) <= 6
  ),
  created_at timestamptz not null default now()
);

alter table public.daily_discovery_snapshots enable row level security;
revoke all on public.daily_discovery_snapshots from public, anon, authenticated;
grant select, insert, update, delete on public.daily_discovery_snapshots to service_role;

create function public.get_daily_discovery()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  today date := public.current_puzzle_date();
  snapshot jsonb;
begin
  select picks into snapshot
  from public.daily_discovery_snapshots where pick_date = today;

  if snapshot is null then
    perform pg_catalog.pg_advisory_xact_lock(471209, today - date '2000-01-01');
    select picks into snapshot
    from public.daily_discovery_snapshots where pick_date = today;

    if snapshot is null then
      with keyed as (
        select item.*,
          btrim(regexp_replace(
            regexp_replace(lower(normalize(item.book_title, NFKD)), U&'[\0300-\036f]', '', 'g'),
            '[^a-z0-9]+', ' ', 'g'
          )) || '|' || btrim(regexp_replace(
            regexp_replace(lower(normalize(item.author, NFKD)), U&'[\0300-\036f]', '', 'g'),
            '[^a-z0-9]+', ' ', 'g'
          )) as work_key
        from public.find_catalogue_adaptations as item
      ),
      works as (
        select distinct on (work_key) *
        from keyed
        order by work_key, isbn13
      ),
      previous as (
        select picks from public.daily_discovery_snapshots
        where pick_date < today order by pick_date desc limit 1
      ),
      chosen as (
        select works.*,
          exists (
            select 1 from previous, jsonb_array_elements(previous.picks) as pick
            where pick ->> 'work_key' = works.work_key
          ) as repeated,
          md5(today::text || ':' || works.work_key) as daily_order
        from works
        order by repeated, daily_order, isbn13
        limit 6
      )
      select coalesce(
        jsonb_agg(to_jsonb(chosen) - 'repeated' - 'daily_order'
          order by repeated, daily_order, isbn13),
        '[]'::jsonb
      ) into snapshot
      from chosen;

      insert into public.daily_discovery_snapshots (pick_date, picks) values (today, snapshot);
    end if;
  end if;

  return jsonb_build_object('pick_date', today, 'picks', snapshot);
end;
$$;

revoke all on function public.get_daily_discovery() from public, anon;
grant execute on function public.get_daily_discovery() to authenticated, service_role;

comment on table public.daily_discovery_snapshots is
  'Immutable daily Find selections, including frozen catalogue metadata and normalized work identities.';
comment on function public.get_daily_discovery() is
  'Publishes one shared six-work Find snapshot per Europe/Berlin day on first access, avoiding the previous set when possible.';
