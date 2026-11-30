create table public.puzzle_preparation_jobs (
  isbn13 text primary key references public.catalog_items (isbn13) on delete cascade,
  requested_by uuid not null references auth.users (id) on delete cascade,
  status text not null check (status in ('QUEUED', 'PROCESSING', 'READY', 'FAILED')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  error_message text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index puzzle_preparation_jobs_user_created_idx
  on public.puzzle_preparation_jobs (requested_by, created_at desc);

create index puzzle_preparation_jobs_pending_idx
  on public.puzzle_preparation_jobs (status, updated_at)
  where status in ('QUEUED', 'PROCESSING');

alter table public.puzzle_preparation_jobs enable row level security;

create policy "users can read their own puzzle preparation jobs"
  on public.puzzle_preparation_jobs for select
  to authenticated
  using (requested_by = (select auth.uid()));

grant select on public.puzzle_preparation_jobs to authenticated;
grant select, insert, update, delete on public.puzzle_preparation_jobs to service_role;
