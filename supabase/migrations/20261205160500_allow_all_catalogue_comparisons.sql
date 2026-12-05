drop policy if exists "approved published comparisons are readable"
  on public.adaptation_comparisons;

create policy "approved catalogue comparisons are readable"
  on public.adaptation_comparisons for select
  to authenticated
  using (editorial_status = 'APPROVED');

comment on policy "approved catalogue comparisons are readable"
  on public.adaptation_comparisons is
  'Approved comparison copy is catalogue-wide and does not reveal scheduled puzzle hints or answers.';
