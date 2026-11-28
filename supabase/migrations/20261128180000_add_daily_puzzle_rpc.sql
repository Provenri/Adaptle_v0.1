create or replace function public.get_daily_puzzle(puzzle_date date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with exact_thread as (
    select pair.*
    from public.common_thread_pairs as pair
    where pair.scheduled_date = puzzle_date
  ),
  latest_thread as (
    select pair.*
    from public.common_thread_pairs as pair
    where pair.scheduled_date <= puzzle_date
    order by pair.scheduled_date desc
    limit 1
  ),
  selected_thread as (
    select * from exact_thread
    union all
    select * from latest_thread
    where not exists (select 1 from exact_thread)
  )
  select jsonb_build_object(
    'books',
      coalesce(
        (
          select jsonb_agg(to_jsonb(book) order by book.isbn13)
          from public.catalog_items as book
          where book.scheduled_date = puzzle_date
        ),
        '[]'::jsonb
      ),
    'thread',
      (select to_jsonb(thread) from selected_thread as thread limit 1),
    'bonusRows',
      coalesce(
        (
          select jsonb_agg(to_jsonb(book))
          from public.catalog_items as book
          where book.isbn13 in (
            select thread.item_a_isbn13 from selected_thread as thread
            union
            select thread.item_b_isbn13 from selected_thread as thread
          )
        ),
        '[]'::jsonb
      )
  );
$$;

grant execute on function public.get_daily_puzzle(date) to authenticated;
