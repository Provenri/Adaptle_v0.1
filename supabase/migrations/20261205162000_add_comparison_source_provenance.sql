alter table public.adaptation_comparisons
  add column book_source text,
  add column movie_source text,
  add column sources_retrieved_at timestamptz,
  add constraint adaptation_comparisons_book_source_check
    check (book_source in ('GOOGLE_BOOKS', 'OPEN_LIBRARY')),
  add constraint adaptation_comparisons_movie_source_check
    check (movie_source = 'TMDB'),
  add constraint adaptation_comparisons_sources_retrieved_check
    check (
      (book_source is null and movie_source is null and sources_retrieved_at is null)
      or (book_source is not null and movie_source is not null and sources_retrieved_at is not null)
    );

comment on column public.adaptation_comparisons.book_source is
  'Provenance label for the offline book synopsis input; raw source prose is never stored.';
comment on column public.adaptation_comparisons.movie_source is
  'TMDB provenance label for the offline movie synopsis input; raw overview text is never stored.';
comment on column public.adaptation_comparisons.sources_retrieved_at is
  'When the source-backed comparison evidence was retrieved for offline editorial generation.';
