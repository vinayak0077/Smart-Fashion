-- Smart Fashion | Phase 6 | 044 (added) staff notes must never reach customers or visitors (PART 5.6: staff notes are never returned)
-- return_requests.staff_note / reviewed_by: a customer may read their own return rows, so these columns are taken out of the browser grant.
-- reviews.moderation_note / moderated_by / idempotency_key: visitors (anon) can read approved reviews, so these are taken out too.
-- CONSEQUENCES (check after running):
--   * Any browser query that uses select=* on return_requests or reviews now fails with "permission denied". Repositories must name columns.
--   * Staff (Phase 8) read staff_note / moderation_note through a server function.
-- Staff may still UPDATE the moderation columns (the column UPDATE grants from 001600 are re-stated below).
-- Re-runnable.

revoke select on public.return_requests from authenticated;
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'return_requests' and column_name not in ('staff_note', 'reviewed_by');
  execute format('grant select (%s) on public.return_requests to authenticated', v_cols);
end;
$$;

revoke select on public.reviews from anon, authenticated;
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'reviews' and column_name not in ('moderation_note', 'moderated_by', 'idempotency_key');
  execute format('grant select (%s) on public.reviews to anon, authenticated', v_cols);
end;
$$;
grant update (status, moderated_by, moderated_at, moderation_note) on public.reviews to authenticated;

-- END OF FILE
