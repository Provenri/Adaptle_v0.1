create table public.apple_books_cache (
  isbn13 text not null check (isbn13 ~ '^[0-9]{13}$'),
  country text not null check (country ~ '^[A-Z]{2}$'),
  apple_track_id bigint,
  apple_title text,
  apple_author text,
  artwork_url text,
  product_url text,
  available boolean not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (isbn13, country)
);

alter table public.apple_books_cache enable row level security;

create policy "apple books cache readable"
  on public.apple_books_cache for select
  to authenticated
  using (true);

grant select on public.apple_books_cache to authenticated;
grant select, insert, update, delete on public.apple_books_cache to service_role;

create or replace function public.cache_apple_books_listing(
  p_isbn13 text,
  p_country text,
  p_available boolean,
  p_apple_track_id bigint default null,
  p_apple_title text default null,
  p_apple_author text default null,
  p_artwork_url text default null,
  p_product_url text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.apple_books_cache (
    isbn13,
    country,
    apple_track_id,
    apple_title,
    apple_author,
    artwork_url,
    product_url,
    available,
    fetched_at,
    expires_at,
    updated_at
  )
  values (
    p_isbn13,
    upper(p_country),
    p_apple_track_id,
    p_apple_title,
    p_apple_author,
    p_artwork_url,
    p_product_url,
    p_available,
    now(),
    now() + case when p_available then interval '30 days' else interval '7 days' end,
    now()
  )
  on conflict (isbn13, country) do update set
    apple_track_id = excluded.apple_track_id,
    apple_title = excluded.apple_title,
    apple_author = excluded.apple_author,
    artwork_url = excluded.artwork_url,
    product_url = excluded.product_url,
    available = excluded.available,
    fetched_at = now(),
    expires_at = excluded.expires_at,
    updated_at = now();
end;
$$;

revoke all on function public.cache_apple_books_listing(
  text,
  text,
  boolean,
  bigint,
  text,
  text,
  text,
  text
) from public;
