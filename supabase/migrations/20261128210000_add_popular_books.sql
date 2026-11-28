create table public.popular_seed_items (
  isbn13 text primary key references public.catalog_items (isbn13) on delete cascade,
  priority integer not null check (priority > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.popular_seed_items enable row level security;

comment on table public.popular_seed_items is
  'Service-managed cold-start recommendations. Exposed only through get_popular_books().';

create index if not exists user_library_isbn13_idx on public.user_library (isbn13);
create index if not exists user_library_saved_at_isbn13_idx
  on public.user_library (saved_at, isbn13);

grant select, insert, update, delete on public.popular_seed_items to service_role;
revoke all on table public.popular_seed_items from anon, authenticated;

with seed(isbn13, priority) as (
  values
    ('9780451480798'::text, 10),
    ('9780307588388'::text, 20),
    ('9788027601370'::text, 30),
    ('9780142000694'::text, 40),
    ('9781501132933'::text, 50),
    ('9780099283072'::text, 60),
    ('9780399551239'::text, 70),
    ('9780553550610'::text, 80),
    ('9780307481306'::text, 90),
    ('9780553211764'::text, 100),
    ('9780689316142'::text, 110),
    ('9781405203630'::text, 120)
)
insert into public.popular_seed_items (isbn13, priority)
select seed.isbn13, seed.priority
from seed
join public.catalog_items as item on item.isbn13 = seed.isbn13
on conflict (isbn13) do update set priority = excluded.priority;

create or replace function public.get_popular_books(
  p_period_days integer default null,
  p_limit integer default 10
)
returns table (
  isbn13 text,
  book_title text,
  author text,
  publication_year integer,
  genre text,
  cover_theme text,
  tmdb_id integer,
  movie_title text,
  release_year integer,
  director text,
  movie_poster_path text,
  lead_actors jsonb,
  lead_characters jsonb,
  setting_hint text,
  character_hint text,
  story_premise text,
  premise_short text,
  premise_decoys text[],
  premise_keywords text[],
  source text,
  reader_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with organic as (
    select
      shelf.isbn13,
      count(distinct shelf.user_id)::integer as reader_count
    from public.user_library as shelf
    join public.catalog_items as item on item.isbn13 = shelf.isbn13
    where
      (item.scheduled_date is null or item.scheduled_date <= public.current_puzzle_date())
      and (
        p_period_days is null
        or shelf.saved_at >= now() - make_interval(days => greatest(0, p_period_days))
      )
    group by shelf.isbn13
    having count(distinct shelf.user_id) >= 5
  ),
  organic_books as (
    select
      item.*,
      'organic'::text as source,
      organic.reader_count,
      0::integer as source_rank,
      0::integer as seed_priority
    from organic
    join public.catalog_items as item on item.isbn13 = organic.isbn13
  ),
  seed_books as (
    select
      item.*,
      'curated'::text as source,
      null::integer as reader_count,
      1::integer as source_rank,
      seed.priority as seed_priority
    from public.popular_seed_items as seed
    join public.catalog_items as item on item.isbn13 = seed.isbn13
    where
      seed.active
      and (item.scheduled_date is null or item.scheduled_date <= public.current_puzzle_date())
      and not exists (select 1 from organic_books as organic where organic.isbn13 = item.isbn13)
  ),
  recommendations as (
    select * from organic_books
    union all
    select * from seed_books
  )
  select
    recommendations.isbn13,
    recommendations.book_title,
    recommendations.author,
    recommendations.publication_year,
    recommendations.genre,
    recommendations.cover_theme,
    recommendations.tmdb_id,
    recommendations.movie_title,
    recommendations.release_year,
    recommendations.director,
    recommendations.movie_poster_path,
    recommendations.lead_actors,
    recommendations.lead_characters,
    recommendations.setting_hint,
    recommendations.character_hint,
    recommendations.story_premise,
    recommendations.premise_short,
    recommendations.premise_decoys,
    recommendations.premise_keywords,
    recommendations.source,
    recommendations.reader_count
  from recommendations
  order by
    recommendations.source_rank,
    recommendations.reader_count desc nulls last,
    recommendations.seed_priority,
    recommendations.book_title
  limit greatest(1, least(coalesce(p_limit, 10), 20));
$$;

revoke all on function public.get_popular_books(integer, integer) from public;
grant execute on function public.get_popular_books(integer, integer) to authenticated;
