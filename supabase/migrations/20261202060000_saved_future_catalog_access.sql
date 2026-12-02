-- A saved book remains playable even when it is scheduled for a future puzzle.
-- Discovery continues to filter future dates independently of this policy.
create policy "saved catalog items readable early"
  on public.catalog_items for select
  to authenticated
  using (
    exists (
      select 1
      from public.user_library as shelf
      where shelf.user_id = (select auth.uid())
        and shelf.isbn13 = catalog_items.isbn13
    )
  );
