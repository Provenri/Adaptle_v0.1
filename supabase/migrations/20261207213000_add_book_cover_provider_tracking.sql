alter table public.catalog_items
  add column book_cover_provider text
    check (book_cover_provider in ('GOOGLE_BOOKS', 'ISBNDB')),
  add column book_cover_checked_at timestamptz;

comment on column public.catalog_items.book_cover_provider is
  'Provider of the persisted book cover URL.';
comment on column public.catalog_items.book_cover_checked_at is
  'Most recent general cover lookup, including fallback providers and negative results.';
