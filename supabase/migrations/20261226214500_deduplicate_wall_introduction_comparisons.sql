delete from public.wall_snippets as introduction
where introduction.publication_event = 'INTRODUCTION'
  and introduction.snippet_type in ('WHY_READ', 'WHY_WATCH', 'MAIN_DIFFERENCE')
  and exists (
    select 1
    from public.wall_snippets as published
    where published.isbn13 = introduction.isbn13
      and published.publication_cycle = introduction.publication_cycle
      and published.snippet_type = introduction.snippet_type
      and published.publication_event = 'ADDITION'
      and published.slot_start > introduction.slot_start
  );

comment on table public.wall_snippets is
  'Immutable shared Wall entries. Introductions contain one complete base Comparison bundle plus a Thread, followed by one unseen difference or Thread per addition.';
