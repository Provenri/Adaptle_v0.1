create function public.get_surprise_adaptations(
  p_exclude_isbns text[] default '{}',
  p_cover_filter text default 'any',
  p_library_filter text default 'any',
  p_library_isbns text[] default '{}',
  p_library_keys text[] default '{}'
)
returns setof public.find_catalogue_adaptations
language plpgsql
volatile
security invoker
set search_path = public
as $$
begin
  if p_cover_filter is null or p_cover_filter not in ('any', 'yes', 'no')
    or p_library_filter is null or p_library_filter not in ('any', 'yes', 'no')
    or p_exclude_isbns is null or cardinality(p_exclude_isbns) > 3
    or p_library_isbns is null or cardinality(p_library_isbns) > 10000
    or p_library_keys is null or cardinality(p_library_keys) > 10000
  then
    raise exception 'Invalid Surprise filters or identities' using errcode = '22023';
  end if;

  return query
  select item.*
  from public.find_catalogue_adaptations as item
  where (
    p_cover_filter = 'any'
    or (nullif(coalesce(item.book_cover_url, item.google_books_cover_url), '') is not null)
      = (p_cover_filter = 'yes')
  ) and (
    p_library_filter = 'any'
    or (
      item.isbn13 = any(p_library_isbns)
      or (
        btrim(regexp_replace(
          regexp_replace(lower(normalize(item.book_title, NFKD)), U&'[\0300-\036f]', '', 'g'),
          '[^a-z0-9]+', ' ', 'g'
        )) || '|' || btrim(regexp_replace(
          regexp_replace(lower(normalize(item.author, NFKD)), U&'[\0300-\036f]', '', 'g'),
          '[^a-z0-9]+', ' ', 'g'
        ))
      ) = any(p_library_keys)
    ) = (p_library_filter = 'yes')
  )
  order by item.isbn13 = any(p_exclude_isbns), random()
  limit 3;
end;
$$;

revoke all on function public.get_surprise_adaptations(text[], text, text, text[], text[])
  from public, anon;
grant execute on function public.get_surprise_adaptations(text[], text, text, text[], text[])
  to authenticated, service_role;

comment on function public.get_surprise_adaptations(text[], text, text, text[], text[]) is
  'Selects up to three distinct Find adaptations in one call, preferring new picks and preserving cover and saved-edition filters.';
