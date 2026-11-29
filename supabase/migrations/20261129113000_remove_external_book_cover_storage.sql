drop function if exists public.approve_book_cover(text, text);
drop function if exists public.pending_book_cover_cleanup();
drop function if exists public.remove_book_cover_metadata(text);
drop function if exists public.mark_book_cover_blocked(text, text);
drop function if exists public.cache_apple_books_listing(
  text,
  text,
  boolean,
  bigint,
  text,
  text,
  text,
  text
);

drop table if exists public.apple_books_cache;
drop table if exists public.book_cover_assets;
