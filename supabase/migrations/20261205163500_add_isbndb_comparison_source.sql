alter table public.adaptation_comparisons
  drop constraint if exists adaptation_comparisons_book_source_check;

alter table public.adaptation_comparisons
  add constraint adaptation_comparisons_book_source_check
    check (book_source in ('GOOGLE_BOOKS', 'OPEN_LIBRARY', 'ISBNDB'));
