alter table public.book_cover_assets
  add column if not exists object_path_150 text,
  add column if not exists object_path_300 text,
  add column if not exists byte_size_150 integer,
  add column if not exists byte_size_300 integer;

update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']::text[]
where id = 'book-covers';

create or replace function public.mark_book_cover_blocked(
  p_isbn13 text,
  p_reason text
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.book_cover_assets (
    isbn13,
    status,
    blocked_reason,
    source_url,
    object_path,
    object_path_150,
    object_path_300,
    fetched_at,
    last_checked_at,
    updated_at
  )
  values (
    p_isbn13,
    'blocked',
    nullif(btrim(p_reason), ''),
    null,
    null,
    null,
    null,
    null,
    now(),
    now()
  )
  on conflict (isbn13) do update set
    status = 'blocked',
    blocked_reason = excluded.blocked_reason,
    source_url = null,
    object_path = null,
    object_path_150 = null,
    object_path_300 = null,
    fetched_at = null,
    last_checked_at = now(),
    updated_at = now();
end;
$$;
