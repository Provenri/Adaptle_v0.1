begin;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  tmdb_id, movie_title, release_year, director, movie_poster_path,
  setting_hint, character_hint, story_premise, premise_short,
  premise_decoys, premise_keywords, scheduled_date
)
select
  '979991000000' || n,
  'Playable date book ' || n,
  'Playable date author ' || n,
  2000 + n,
  'Drama',
  'literary_terracotta',
  400 + n,
  'Playable date film ' || n,
  2010 + n,
  'Playable date director ' || n,
  '/playable-date-' || n || '.jpg',
  'Playable date setting ' || n,
  'Playable date characters ' || n,
  'Playable date premise ' || n,
  'Playable date answer ' || n,
  array['Playable date decoy A ' || n, 'Playable date decoy B ' || n],
  array['playable date hint ' || n, 'second hint ' || n],
  date '2099-01-01'
from generate_series(1, 5) as n;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  tmdb_id, movie_title, release_year, director, movie_poster_path,
  setting_hint, character_hint, story_premise, premise_short,
  premise_decoys, premise_keywords, scheduled_date
)
select
  '979992000000' || n,
  'Incomplete date book ' || n,
  'Incomplete date author ' || n,
  2000 + n,
  'Drama',
  'literary_terracotta',
  500 + n,
  'Incomplete date film ' || n,
  2010 + n,
  'Incomplete date director ' || n,
  '/incomplete-date-' || n || '.jpg',
  'Incomplete date setting ' || n,
  'Incomplete date characters ' || n,
  'Incomplete date premise ' || n,
  'Incomplete date answer ' || n,
  array['Incomplete date decoy A ' || n, 'Incomplete date decoy B ' || n],
  array['incomplete date hint ' || n, 'second hint ' || n],
  date '2098-12-31'
from generate_series(1, 4) as n;

insert into public.common_thread_pairs (
  scheduled_date,
  pair_mode,
  item_a_isbn13,
  item_b_isbn13,
  connection_category,
  connection_detail,
  decoy_1_category,
  decoy_1_detail,
  decoy_2_category,
  decoy_2_detail
) values (
  date '2099-01-01',
  'BOOK_PAIR',
  '9799910000001',
  '9799910000002',
  'The Setting',
  'Playable date connection',
  'The Author',
  'Wrong author',
  'The Plot',
  'Wrong plot'
);

select is(
  array(select public.get_playable_puzzle_dates(date '2099-01-02', 7)),
  array[date '2099-01-01'],
  'Only complete scheduled days with a bonus are playable'
);

rollback;
