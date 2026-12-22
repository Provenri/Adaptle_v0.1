begin;

update public.adaptation_comparisons
set editorial_status = 'DRAFT', reviewed_at = null
where isbn13 not like '979993%';

update public.adaptation_differences
set editorial_status = 'DRAFT', reviewed_at = null
where isbn13 not like '979993%';

delete from public.book_connections
where isbn13 not like '979993%';

insert into public.catalog_items (
  isbn13, book_title, author, publication_year, genre, cover_theme,
  book_cover_url, book_cover_publisher, tmdb_id, movie_title, release_year,
  director, movie_poster_path
)
values
  (
    '9799930000001', 'Balanced source', 'Author', 2000, 'Drama',
    'literary_terracotta', 'https://example.invalid/source.jpg', 'Publisher',
    201, 'Balanced film', 2010, 'Director', '/source.jpg'
  ),
  (
    '9799930000002', 'Balanced partner one', 'Author', 2001, 'Drama',
    'literary_terracotta', 'https://example.invalid/one.jpg', 'Publisher',
    202, 'Balanced partner film one', 2011, 'Director', '/one.jpg'
  ),
  (
    '9799930000003', 'Balanced partner two', 'Author', 2002, 'Drama',
    'literary_terracotta', 'https://example.invalid/two.jpg', 'Publisher',
    203, 'Balanced partner film two', 2012, 'Director', '/two.jpg'
  ),
  (
    '9799930000004', 'Balanced fallback source', 'Author', 2003, 'Drama',
    'literary_terracotta', 'https://example.invalid/fallback.jpg', 'Publisher',
    204, 'Balanced fallback film', 2013, 'Director', '/fallback.jpg'
  );

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
) values (
  '9799930000001', 'REMIX', 'Reviewed', 'EITHER',
  'Read the complete written story.', 'Watch the shorter screen story.',
  'The versions keep a premise but change the focus.', 'APPROVED', now()
);

insert into public.adaptation_differences (
  isbn13, position, category, detail, editorial_status, reviewed_at
) values
  (
    '9799930000001', 1, 'CHARACTER',
    'The film combines two investigators into one lead character.',
    'APPROVED', now()
  ),
  (
    '9799930000001', 2, 'PLOT',
    'The book follows a second investigation that the film omits.',
    'APPROVED', now()
  );

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
) values
  (
    '9799930000001', 'MOVIE', 1, '9799930000002',
    'The Director', 'The films share the same director.'
  ),
  (
    '9799930000001', 'MOVIE', 2, '9799930000003',
    'The Plot', 'The films both center a missing person.'
  );

do $$
declare
  scheduled_slot timestamptz := timestamptz '2099-01-01 00:00:00+00';
begin
  perform public.publish_wall_slot(scheduled_slot);

  if (
    select count(*)
    from public.wall_snippets
    where slot_start >= scheduled_slot
      and slot_start < scheduled_slot + interval '1 minute'
      and isbn13 = '9799930000001'
      and publication_kind = 'SCHEDULED'
  ) <> 2 then
    raise exception 'A scheduled pair update must publish one difference and one thread';
  end if;
  if not exists (
    select 1
    from public.wall_snippets
    where isbn13 = '9799930000001'
      and slot_start >= scheduled_slot
      and slot_start < scheduled_slot + interval '1 minute'
      and snippet_type = 'SPECIFIC_DIFFERENCE'
  ) or not exists (
    select 1
    from public.wall_snippets
    where isbn13 = '9799930000001'
      and slot_start >= scheduled_slot
      and slot_start < scheduled_slot + interval '1 minute'
      and snippet_type = 'COMMON_THREAD'
  ) then
    raise exception 'Scheduled pair updates must balance specific differences and threads';
  end if;

  perform public.refresh_wall_feed();

  if (
    select count(*)
    from public.wall_snippets
    where isbn13 = '9799930000001'
      and publication_kind = 'MANUAL'
  ) <> 2 then
    raise exception 'A manual pair refresh must publish one remaining difference and thread';
  end if;
  if (
    select count(distinct snippet_type)
    from public.wall_snippets
    where isbn13 = '9799930000001'
      and publication_kind = 'MANUAL'
  ) <> 2 then
    raise exception 'Manual pair updates must contain distinct difference and thread snippets';
  end if;
end;
$$;

update public.adaptation_comparisons
set editorial_status = 'DRAFT', reviewed_at = null
where isbn13 = '9799930000001';

update public.adaptation_differences
set editorial_status = 'DRAFT', reviewed_at = null
where isbn13 = '9799930000001';

delete from public.book_connections
where isbn13 = '9799930000001';

insert into public.adaptation_comparisons (
  isbn13, archetype, badge_label, recommended_order, read_first_if,
  watch_first_if, one_line_verdict, editorial_status, reviewed_at
) values (
  '9799930000004', 'REMIX', 'Reviewed fallback', 'EITHER',
  'Read the complete written story.', 'Watch the concise screen story.',
  'The shared premise receives different treatment.', 'APPROVED', now()
);

insert into public.book_connections (
  isbn13, mode, rank, partner_isbn13, connection_category, connection_detail
) values (
  '9799930000004', 'MOVIE', 1, '9799930000002',
  'The Director', 'The films share the same director.'
);

do $$
declare
  fallback_slot timestamptz := timestamptz '2099-01-01 00:30:00+00';
begin
  if (
    select count(distinct candidate_order)
    from public.wall_snippet_candidates()
    where isbn13 = '9799930000004'
      and snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
  ) <> 1
    or (
      select min(candidate_order)
      from public.wall_snippet_candidates()
      where isbn13 = '9799930000004'
        and snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
    ) <> 0
  then
    raise exception 'Legacy comparison candidates must defer ordering to the refresh hash';
  end if;

  perform public.publish_wall_slot(fallback_slot);

  if (
    select count(*)
    from public.wall_snippets
    where slot_start >= fallback_slot
      and slot_start < fallback_slot + interval '1 minute'
      and isbn13 = '9799930000004'
  ) <> 2 then
    raise exception 'A pair without specific differences must still publish two sections';
  end if;
  if not exists (
    select 1
    from public.wall_snippets
    where slot_start >= fallback_slot
      and slot_start < fallback_slot + interval '1 minute'
      and isbn13 = '9799930000004'
      and snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
  ) or not exists (
    select 1
    from public.wall_snippets
    where slot_start >= fallback_slot
      and slot_start < fallback_slot + interval '1 minute'
      and isbn13 = '9799930000004'
      and snippet_type = 'COMMON_THREAD'
  ) then
    raise exception 'Fallback Comparison and Common Thread must be published together';
  end if;
end;
$$;

rollback;
