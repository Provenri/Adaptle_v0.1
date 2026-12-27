alter table public.adaptation_comparisons
  drop constraint adaptation_comparisons_book_source_check;

alter table public.adaptation_comparisons
  add constraint adaptation_comparisons_book_source_check
  check (
    book_source = any (
      array['GOOGLE_BOOKS'::text, 'OPEN_LIBRARY'::text, 'ISBNDB'::text, 'CATALOGUE_PREMISE'::text]
    )
  );
