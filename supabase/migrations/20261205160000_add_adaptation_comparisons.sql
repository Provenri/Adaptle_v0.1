create table public.adaptation_comparisons (
  isbn13 text primary key references public.catalog_items (isbn13) on delete cascade,
  archetype text not null check (archetype in (
    'TWIST_TRAP',
    'GLOW_UP',
    'REMIX',
    'LORE_ICEBERG',
    'FAITHFUL_CONDENSED',
    'VIBE_SHIFT'
  )),
  badge_label text not null check (
    char_length(btrim(badge_label)) between 1 and 40
  ),
  recommended_order text not null check (
    recommended_order in ('BOOK_FIRST', 'MOVIE_FIRST', 'EITHER')
  ),
  read_first_if text not null check (
    char_length(btrim(read_first_if)) between 8 and 150
  ),
  watch_first_if text not null check (
    char_length(btrim(watch_first_if)) between 8 and 150
  ),
  one_line_verdict text not null check (
    char_length(btrim(one_line_verdict)) between 8 and 120
  ),
  editorial_status text not null default 'DRAFT' check (
    editorial_status in ('DRAFT', 'APPROVED', 'REJECTED')
  ),
  content_version integer not null default 1 check (content_version > 0),
  generated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  check (editorial_status <> 'APPROVED' or reviewed_at is not null)
);

alter table public.adaptation_comparisons enable row level security;

revoke all on public.adaptation_comparisons from public, anon, authenticated;
grant select on public.adaptation_comparisons to authenticated;
grant select, insert, update, delete on public.adaptation_comparisons to service_role;

create policy "approved published comparisons are readable"
  on public.adaptation_comparisons for select
  to authenticated
  using (
    editorial_status = 'APPROVED'
    and exists (
      select 1
      from public.catalog_items as item
      where item.isbn13 = adaptation_comparisons.isbn13
        and (item.scheduled_date is null or item.scheduled_date <= public.current_puzzle_date())
        and item.tmdb_id is not null
        and nullif(btrim(item.movie_title), '') is not null
    )
  );

comment on table public.adaptation_comparisons is
  'Editorially reviewed, spoiler-aware book and screen adaptation comparisons.';
comment on column public.adaptation_comparisons.editorial_status is
  'Only APPROVED rows are readable by authenticated clients; generation and review remain service-role-only.';
