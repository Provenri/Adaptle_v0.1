alter table public.book_cover_assets
  add column if not exists source_isbn13 text
    check (source_isbn13 is null or source_isbn13 ~ '^[0-9]{13}$');
