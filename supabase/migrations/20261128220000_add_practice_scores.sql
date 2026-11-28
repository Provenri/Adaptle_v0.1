create table public.practice_scores (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  isbn13 text not null references public.catalog_items (isbn13),
  points integer not null check (points between 0 and 3),
  completed_at timestamptz not null default now()
);

create index practice_scores_user_completed_idx
  on public.practice_scores (user_id, completed_at desc);

alter table public.practice_scores enable row level security;

create policy "own practice scores"
  on public.practice_scores for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.practice_scores to authenticated;
grant select, insert, update, delete on public.practice_scores to service_role;
