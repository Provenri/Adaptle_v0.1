create or replace function public.pending_book_cover_cleanup()
returns table (
  isbn13 text,
  object_path text,
  object_path_150 text,
  object_path_300 text
)
language sql
stable
security definer
set search_path = public
as $$
  select isbn13, object_path, object_path_150, object_path_300
  from public.book_cover_assets
  where
    status in ('ready', 'failed')
    and (
      (status = 'ready' and expires_at <= now())
      or (status = 'failed' and last_checked_at <= now() - interval '30 days')
    );
$$;

revoke all on function public.pending_book_cover_cleanup() from public;
grant execute on function public.pending_book_cover_cleanup() to service_role;

create or replace function public.remove_book_cover_metadata(p_isbn13 text)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.book_cover_assets
  set
    status = case when status = 'blocked' then status else 'failed' end,
    source_url = null,
    object_path = null,
    object_path_150 = null,
    object_path_300 = null,
    content_type = null,
    byte_size = null,
    byte_size_150 = null,
    byte_size_300 = null,
    fetched_at = null,
    expires_at = null,
    last_checked_at = now(),
    updated_at = now()
  where isbn13 = p_isbn13;
$$;

revoke all on function public.remove_book_cover_metadata(text) from public;
grant execute on function public.remove_book_cover_metadata(text) to service_role;
