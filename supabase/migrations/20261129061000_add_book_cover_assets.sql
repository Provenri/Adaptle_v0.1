create table public.book_cover_assets (
  isbn13 text primary key check (isbn13 ~ '^[0-9]{13}$'),
  provider text not null default 'isbndb',
  provider_record_id text,
  source_url text,
  object_path text,
  content_type text,
  byte_size integer,
  status text not null default 'pending'
    check (status in ('pending', 'ready', 'failed', 'blocked')),
  blocked_reason text,
  fetched_at timestamptz,
  last_checked_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.book_cover_assets enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'book-covers',
  'book-covers',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

grant select, insert, update, delete on public.book_cover_assets to service_role;
revoke all on table public.book_cover_assets from anon, authenticated;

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
    now(),
    now()
  )
  on conflict (isbn13) do update set
    status = 'blocked',
    blocked_reason = excluded.blocked_reason,
    source_url = null,
    object_path = null,
    fetched_at = null,
    last_checked_at = now(),
    updated_at = now();
end;
$$;

revoke all on function public.mark_book_cover_blocked(text, text) from public;
grant execute on function public.mark_book_cover_blocked(text, text) to service_role;
