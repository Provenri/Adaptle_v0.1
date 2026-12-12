create or replace view public.find_catalogue_adaptations
with (security_invoker = false, security_barrier = true)
as
select
  item.isbn13,
  item.book_title,
  item.author,
  item.publication_year,
  item.number_of_pages,
  item.genre,
  item.cover_theme,
  item.book_cover_url,
  item.book_cover_publisher,
  item.google_books_cover_url,
  item.tmdb_id,
  item.movie_title,
  item.release_year,
  item.director,
  item.movie_poster_path,
  item.lead_actors,
  item.lead_characters,
  item.lead_profile_paths,
  item.lead_actor_genders,
  case
    when item.scheduled_date is null
      or item.scheduled_date <= public.current_puzzle_date()
    then item.setting_hint
  end as setting_hint,
  case
    when item.scheduled_date is null
      or item.scheduled_date <= public.current_puzzle_date()
    then item.character_hint
  end as character_hint,
  case
    when item.scheduled_date is null
      or item.scheduled_date <= public.current_puzzle_date()
    then item.story_premise
  end as story_premise,
  case
    when item.scheduled_date is null
      or item.scheduled_date <= public.current_puzzle_date()
    then item.premise_short
  end as premise_short,
  case
    when item.scheduled_date is null
      or item.scheduled_date <= public.current_puzzle_date()
    then item.premise_decoys
  end as premise_decoys,
  case
    when item.scheduled_date is null
      or item.scheduled_date <= public.current_puzzle_date()
    then item.premise_keywords
  end as premise_keywords,
  (
    item.scheduled_date is null
    or item.scheduled_date <= public.current_puzzle_date()
  ) as premise_available
from public.catalog_items as item
where item.tmdb_id is not null
  and nullif(btrim(item.movie_title), '') is not null;

revoke all on public.find_catalogue_adaptations from public, anon;
grant select on public.find_catalogue_adaptations to authenticated, service_role;

comment on view public.find_catalogue_adaptations is
  'All catalogue adaptations for Find, including future-scheduled works with puzzle-sensitive fields redacted until publication.';
