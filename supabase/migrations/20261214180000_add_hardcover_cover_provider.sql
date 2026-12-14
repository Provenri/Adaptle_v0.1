alter table public.catalog_items
  drop constraint if exists catalog_items_book_cover_provider_check;

alter table public.catalog_items
  add constraint catalog_items_book_cover_provider_check
    check (book_cover_provider in ('GOOGLE_BOOKS', 'ISBNDB', 'OPEN_LIBRARY', 'HARDCOVER'));

comment on column public.catalog_items.book_cover_provider is
  'Provider of the persisted book cover URL. ISBNdb, Open Library and Hardcover covers are cached in the book-covers bucket.';
