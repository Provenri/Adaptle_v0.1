create table public.premise_preparation_jobs (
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

create index premise_preparation_jobs_user_created_idx
  on public.premise_preparation_jobs (requested_by, created_at desc);
create index premise_preparation_jobs_pending_idx
  on public.premise_preparation_jobs (status, updated_at)
  where status in ('QUEUED', 'PROCESSING');

alter table public.premise_preparation_jobs enable row level security;
revoke all on public.premise_preparation_jobs from public, anon, authenticated;
grant select on public.premise_preparation_jobs to authenticated;
grant select, insert, update, delete on public.premise_preparation_jobs to service_role;
create policy "users can read their own premise preparation jobs"
  on public.premise_preparation_jobs for select to authenticated
  using (requested_by = (select auth.uid()));

create function public.request_premise_preparation(
  p_isbn text, p_user_id uuid, p_title text, p_author text,
  p_cover_theme text, p_genre text, p_publication_year integer, p_number_of_pages integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_catalog public.catalog_items%rowtype;
  v_job public.premise_preparation_jobs%rowtype;
begin
  if p_isbn is null or p_isbn !~ '^[0-9]{13}$' or p_user_id is null
     or nullif(btrim(p_title), '') is null or length(p_title) > 300
     or nullif(btrim(p_author), '') is null or length(p_author) > 300
     or p_cover_theme is null or p_cover_theme not in (
       'scifi_teal', 'thriller_navy', 'fantasy_plum',
       'literary_terracotta', 'romance_rose', 'nonfiction_forest'
     ) then
    raise exception 'Invalid premise preparation request';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 1));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_isbn, 2));
  select * into v_catalog from public.catalog_items where isbn13 = p_isbn for update;
  if found then
    if v_catalog.scheduled_date > public.current_puzzle_date() then
      raise exception 'Book is not available';
    end if;
    if nullif(btrim(v_catalog.story_premise), '') is not null then
      return jsonb_build_object('status', 'READY');
    end if;
    if v_catalog.tmdb_id is not null or nullif(v_catalog.movie_title, '') is not null then
      raise exception 'Use puzzle preparation for an adapted book';
    end if;
  end if;
  select * into v_job from public.premise_preparation_jobs where isbn13 = p_isbn for update;
  if found then
    if v_job.status in ('QUEUED', 'PROCESSING')
       and v_job.updated_at > now() - interval '3 minutes' then
      return jsonb_build_object('status', v_job.status);
    end if;
    if v_job.attempt_count >= 8 then
      return jsonb_build_object('error', 'Premise preparation failed after multiple attempts.', 'code', 409);
    end if;
  end if;
  if (select count(*) from public.premise_preparation_jobs
      where requested_by = p_user_id and created_at >= now() - interval '24 hours') >= 5
     and (v_job.isbn13 is null or v_job.requested_by <> p_user_id) then
    return jsonb_build_object('error', 'Premise preparation limit reached. Please try again tomorrow.', 'code', 429);
  end if;
  insert into public.catalog_items (
    isbn13, book_title, author, cover_theme, genre, metadata_source,
    publication_year, number_of_pages
  ) values (
    p_isbn, p_title, p_author, p_cover_theme, p_genre, 'openlibrary_manual',
    p_publication_year, p_number_of_pages
  ) on conflict (isbn13) do nothing;
  insert into public.premise_preparation_jobs (isbn13, requested_by, status)
    values (p_isbn, p_user_id, 'QUEUED')
    on conflict (isbn13) do update set
      status = 'QUEUED', error_message = null, completed_at = null, updated_at = now();
  return jsonb_build_object('status', 'QUEUED');
end;
$$;

revoke all on function public.request_premise_preparation(text, uuid, text, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.request_premise_preparation(text, uuid, text, text, text, text, integer, integer)
  to service_role;
