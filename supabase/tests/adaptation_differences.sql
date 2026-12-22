begin;

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, tmdb_id, movie_title, release_year, director, movie_poster_path,
  story_premise
) values (
  '9799920000001', 'Difference test', 'Author', 2000, 'Drama',
  'literary_terracotta', 'https://example.invalid/book.jpg',
  42, 'Difference film', 2010, 'Director', '/poster.jpg',
  'A complete premise for the difference test.'
);

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
) values (
  '9799920000001', 'REMIX', 'Distinct stories', 'EITHER',
  'Read the complete written version.',
  'Watch the shorter screen version.',
  'The two versions share a premise.',
  'APPROVED', now()
);

insert into public.adaptation_differences (
  isbn13, position, category, detail, editorial_status, reviewed_at
) values
  (
    '9799920000001', 1, 'CHARACTER',
    'The film combines three investigators into one lead.',
    'APPROVED', now()
  ),
  (
    '9799920000001', 2, 'TIMELINE',
    'The book spans decades while the film follows one final season.',
    'APPROVED', now()
  ),
  (
    '9799920000001', 3, 'PLOT',
    'The film omits the novel’s parallel investigation plot.',
    'DRAFT', null
  );

do $$
declare
  failed boolean := false;
begin
  if not has_table_privilege('authenticated', 'public.adaptation_differences', 'SELECT') then
    raise exception 'Authenticated users must read approved differences';
  end if;
  if has_table_privilege('authenticated', 'public.adaptation_differences', 'INSERT')
    or has_table_privilege('anon', 'public.adaptation_differences', 'SELECT')
  then
    raise exception 'Difference write/RLS permissions are incorrect';
  end if;
  if (
    select count(*)
    from public.wall_snippet_candidates()
    where isbn13 = '9799920000001'
      and snippet_type = 'SPECIFIC_DIFFERENCE'
  ) <> 2 then
    raise exception 'Each approved difference must become one Wall candidate';
  end if;
  if (
    select count(distinct connection_category)
    from public.wall_snippet_candidates()
    where isbn13 = '9799920000001'
      and snippet_type = 'SPECIFIC_DIFFERENCE'
  ) <> 2 then
    raise exception 'Difference Wall candidates must keep a distinct category';
  end if;

  begin
    insert into public.adaptation_differences (
      isbn13, position, category, detail, editorial_status, reviewed_at
    ) values (
      '9799920000001', 4, 'ENDING',
      'The film stops before the final chapter without naming its outcome.',
      'APPROVED', now()
    );
  exception when check_violation then
    failed := true;
  end;
  if not failed then
    raise exception 'A fourth difference position must be rejected';
  end if;
end;
$$;

set local role authenticated;
do $$
begin
  if (
    select count(*)
    from public.adaptation_differences
    where isbn13 = '9799920000001'
  ) <> 2 then
    raise exception 'Authenticated readers must see approved differences only';
  end if;
end;
$$;
reset role;

rollback;
