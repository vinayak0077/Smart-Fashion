-- Smart Fashion | Phase 6 | 013 customer-safe columns on orders (DECISIONS_LOG P2-12, P6-05)
-- Migration 001600 let every signed-in user read every orders column except guest_access_token_hash. That included the staff-only
-- columns internal_note, attention_reason and requires_attention, so a customer using the API directly could read them for their own orders.
-- This migration removes those three from the browser's SELECT grant. Row rules (RLS) are unchanged.
-- CONSEQUENCE FOR PHASE 7-8: the admin panel must read those three columns through a server function (not a plain select).
-- Re-runnable. New orders columns added later get NO browser access until this list is extended.

revoke select on public.orders from authenticated;

do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders'
    and column_name not in ('guest_access_token_hash', 'internal_note', 'attention_reason', 'requires_attention');
  execute format('grant select (%s) on public.orders to authenticated', v_cols);
end;
$$;

-- END OF FILE
