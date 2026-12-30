create or replace function public.get_playable_puzzle_dates(
  p_before date,
  p_limit integer default 7
)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select day.scheduled_date
  from (
    select item.scheduled_date
    from public.catalog_items as item
    where item.scheduled_date is not null
      and item.scheduled_date < p_before
      and nullif(btrim(item.book_title), '') is not null
      and nullif(btrim(item.author), '') is not null
      and item.tmdb_id is not null
      and item.release_year is not null
      and nullif(btrim(item.director), '') is not null
      and nullif(btrim(item.setting_hint), '') is not null
      and nullif(btrim(item.character_hint), '') is not null
      and nullif(btrim(item.story_premise), '') is not null
      and nullif(btrim(item.premise_short), '') is not null
      and public.valid_premise_decoys(item.premise_decoys)
      and public.valid_premise_keywords(item.premise_keywords)
    group by item.scheduled_date
    having count(*) = 5
  ) as day
  join public.common_thread_pairs as thread
    on thread.scheduled_date = day.scheduled_date
  where (
    select count(*)
    from public.catalog_items as bonus
    where bonus.isbn13 in (thread.item_a_isbn13, thread.item_b_isbn13)
      and bonus.tmdb_id is not null
      and bonus.movie_title is not null
      and bonus.release_year is not null
      and bonus.director is not null
  ) = 2
  order by day.scheduled_date desc
  limit greatest(1, least(coalesce(p_limit, 7), 7));
$$;

revoke all on function public.get_playable_puzzle_dates(date, integer)
  from public, anon;
grant execute on function public.get_playable_puzzle_dates(date, integer)
  to authenticated, service_role;
