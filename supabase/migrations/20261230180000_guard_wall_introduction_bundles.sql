create or replace function public.guard_wall_introduction_bundle()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  incomplete record;
begin
  select
    snippet.isbn13,
    snippet.publication_cycle
  into incomplete
  from new_wall_snippets as inserted
  join public.wall_snippets as snippet
    on snippet.isbn13 = inserted.isbn13
    and snippet.publication_cycle = inserted.publication_cycle
    and snippet.publication_event = 'INTRODUCTION'
  where inserted.publication_event = 'INTRODUCTION'
  group by snippet.isbn13, snippet.publication_cycle
  having count(distinct snippet.id) <> 4
    or count(distinct snippet.snippet_type) filter (
      where snippet.snippet_type in (
        'WHY_READ',
        'WHY_WATCH',
        'MAIN_DIFFERENCE',
        'COMMON_THREAD'
      )
    ) <> 4
  limit 1;

  if incomplete.isbn13 is not null then
    raise exception
      'Wall introduction for % cycle % must contain exactly four complete sections',
      incomplete.isbn13,
      incomplete.publication_cycle;
  end if;

  return null;
end;
$$;

revoke all on function public.guard_wall_introduction_bundle()
  from public, anon, authenticated;
grant execute on function public.guard_wall_introduction_bundle()
  to service_role;

drop trigger if exists wall_introduction_bundle_guard on public.wall_snippets;
create trigger wall_introduction_bundle_guard
  after insert
  on public.wall_snippets
  referencing new table as new_wall_snippets
  for each statement
  execute function public.guard_wall_introduction_bundle();
