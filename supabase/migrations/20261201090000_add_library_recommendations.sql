create table public.library_recommendations (
  user_id uuid not null default auth.uid(),
  isbn13 text not null,
  recommendation text check (recommendation in ('BOOK', 'MOVIE', 'BOTH')),
  primary key (user_id, isbn13),
  foreign key (user_id, isbn13)
    references public.user_library (user_id, isbn13) on delete cascade
);

alter table public.library_recommendations enable row level security;

create policy "own library recommendations"
  on public.library_recommendations for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.library_recommendations to authenticated;
grant select, insert, update, delete on public.library_recommendations to service_role;
