create or replace view public.find_catalogue_adaptations
with (security_invoker = true, security_barrier = true)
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
  item.setting_hint,
  item.character_hint,
  item.story_premise,
  item.premise_short,
  item.premise_decoys,
  item.premise_keywords,
  nullif(btrim(item.story_premise), '') is not null as premise_available
from public.catalog_items as item
where item.tmdb_id is not null
  and nullif(btrim(item.movie_title), '') is not null;

revoke all on public.find_catalogue_adaptations from public, anon;
grant select on public.find_catalogue_adaptations to authenticated, service_role;

comment on view public.find_catalogue_adaptations is
  'All RLS-visible catalogue adaptations for Find. Future-scheduled works remain available only when the requesting user can read their catalogue row.';
