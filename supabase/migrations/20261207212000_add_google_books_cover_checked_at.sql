alter table public.catalog_items
  add column google_books_cover_checked_at timestamptz;

comment on column public.catalog_items.google_books_cover_checked_at is
  'Most recent Google Books cover lookup, including negative results. Used to avoid repeated quota consumption.';
