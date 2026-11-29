alter table public.book_cover_assets
  drop constraint if exists book_cover_assets_status_check,
  add constraint book_cover_assets_status_check
    check (status in ('pending', 'pending_review', 'ready', 'failed', 'blocked')),
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by text;

update public.book_cover_assets
set status = 'pending_review', reviewed_at = null, reviewed_by = null
where status = 'ready';

create or replace function public.approve_book_cover(
  p_isbn13 text,
  p_reviewer text
)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.book_cover_assets
  set
    status = 'ready',
    reviewed_at = now(),
    reviewed_by = nullif(btrim(p_reviewer), ''),
    updated_at = now()
  where isbn13 = p_isbn13
    and status = 'pending_review'
    and object_path_150 is not null
    and object_path_300 is not null;
$$;

revoke all on function public.approve_book_cover(text, text) from public;
grant execute on function public.approve_book_cover(text, text) to service_role;
