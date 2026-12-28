alter table public.library_recommendations
  add column if not exists alias text;

alter table public.library_recommendations
  drop constraint if exists library_recommendations_alias_check,
  add constraint library_recommendations_alias_check
    check (
      alias is null
      or (char_length(btrim(alias)) between 3 and 24 and alias = btrim(alias))
    );

create or replace function public.get_wall_recommendation_details(p_isbn text)
returns table (
  recommendation text,
  alias text,
  is_current_user boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    item.recommendation,
    item.alias,
    item.user_id = auth.uid() as is_current_user
  from public.library_recommendations as item
  where item.isbn13 = p_isbn
    and item.recommendation is not null
  order by item.alias, item.user_id;
$$;

revoke all on function public.get_wall_recommendation_details(text) from public, anon;
grant execute on function public.get_wall_recommendation_details(text) to authenticated, service_role;
