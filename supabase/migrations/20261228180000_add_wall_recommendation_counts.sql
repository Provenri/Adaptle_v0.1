delete from public.library_recommendations
where recommendation is null;

create or replace function public.get_wall_recommendation_counts(p_isbns text[])
returns table (
  isbn13 text,
  total_recommendations integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    recommendation.isbn13,
    count(*)::integer as total_recommendations
  from public.library_recommendations as recommendation
  where recommendation.isbn13 = any(p_isbns)
    and recommendation.recommendation is not null
  group by recommendation.isbn13;
$$;

revoke all on function public.get_wall_recommendation_counts(text[]) from public, anon;
grant execute on function public.get_wall_recommendation_counts(text[]) to authenticated, service_role;
