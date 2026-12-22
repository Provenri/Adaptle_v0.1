alter table public.adaptation_comparisons
  drop constraint adaptation_comparisons_movie_source_check,
  add constraint adaptation_comparisons_movie_source_check
    check (movie_source in ('TMDB', 'MANUAL_RESEARCH'));

comment on column public.adaptation_comparisons.movie_source is
  'Provenance label for the offline movie evidence: TMDB or independently reviewed manual research.';
