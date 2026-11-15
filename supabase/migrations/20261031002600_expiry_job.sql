-- Smart Fashion | Phase 1 step 3 part B | 007 reservation expiry (D10) + lazy release + housekeeping
-- Stock held for an order that was never paid must come back. Two ways, both call the same function:
--   * release_expired_reservations(): finds every ACTIVE reservation whose time is up and expires its order.
--       - online order in pending_payment      -> transition_order(..., 'expired')   (stock released as 'expired')
--       - COD order in awaiting_confirmation   -> transition_order(..., 'cancelled', 'Not confirmed in time')
--       - any other order status (e.g. already cancelled but reservation left over) -> release_stock only
--     Runs every 5 minutes through pg_cron (if the extension is enabled in your project), and is ALSO called by the
--     Edge Functions at checkout ("lazy release", so a shopper never sees stock that has already timed out).
--   * Paid orders are never expired: an order whose payment is 'paid' is skipped (and flagged requires_attention) so a late
--     payment cannot lose the customer's stock silently. (A webhook that arrives AFTER expiry is handled in step 4: PART 3.4.)
-- Also cleans old rate_limits rows (P1-20) once a day.
-- Server only: EXECUTE for service_role (and pg_cron runs as the database owner).
-- Returns { expired, cancelled, released_only, skipped_paid }.

create or replace function public.release_expired_reservations(p_limit integer default 200)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rec      record;
  v_expired  integer := 0;
  v_cancel   integer := 0;
  v_released integer := 0;
  v_paid     integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    p_limit := 200;
  end if;

  -- One pass per ORDER (several reservation rows can belong to one order). skip locked: two runners never fight.
  for v_rec in
    select o.id as order_id, o.order_status, o.payment_status
    from public.orders o
    where o.id in (select r.order_id from public.stock_reservations r where r.status = 'active' and r.expires_at <= now())
      and not (o.requires_attention and o.payment_status in ('paid', 'partially_refunded', 'refunded'))   -- already flagged: leave for staff
    order by o.placed_at
    limit p_limit
    for update of o skip locked
  loop
    if v_rec.payment_status in ('paid', 'partially_refunded', 'refunded') then
      update public.orders o
         set requires_attention = true, attention_reason = 'Paid order has an expired stock reservation'
       where o.id = v_rec.order_id and not o.requires_attention;
      v_paid := v_paid + 1;
    elsif v_rec.order_status = 'pending_payment' then
      perform public.transition_order(v_rec.order_id, 'expired', 'Payment not completed in time', null, 'system');
      v_expired := v_expired + 1;
    elsif v_rec.order_status = 'awaiting_confirmation' then
      perform public.transition_order(v_rec.order_id, 'cancelled', 'Not confirmed in time', null, 'system');
      v_cancel := v_cancel + 1;
    else
      perform public.release_stock(v_rec.order_id, 'expired');
      v_released := v_released + 1;
    end if;
  end loop;

  return jsonb_build_object('expired', v_expired, 'cancelled', v_cancel, 'released_only', v_released, 'skipped_paid', v_paid);
end;
$$;

revoke all on function public.release_expired_reservations(integer) from public, anon, authenticated;
grant execute on function public.release_expired_reservations(integer) to service_role;

-- Old rate-limit counters (coupon checks etc.): windows older than 1 day are of no use.
create or replace function private.cleanup_rate_limits()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function private.cleanup_rate_limits() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- pg_cron schedule. pg_cron must be enabled for the project (Dashboard > Database > Extensions > pg_cron).
-- If it is not available, this block does nothing and says so; the lazy release at checkout still protects shoppers,
-- but unpaid orders will only be expired when someone checks out. Enable pg_cron and run this migration's block again.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     or exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(j.jobid) from cron.job j where j.jobname in ('sf_release_expired_reservations', 'sf_cleanup_rate_limits');
      perform cron.schedule('sf_release_expired_reservations', '*/5 * * * *', 'select public.release_expired_reservations(200)');
      perform cron.schedule('sf_cleanup_rate_limits', '17 3 * * *', 'select private.cleanup_rate_limits()');
    exception when others then
      raise notice 'pg_cron could not be set up (%). Expiry will only run at checkout until it is enabled.', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available here. Expiry will only run at checkout until it is enabled.';
  end if;
end $$;

-- END OF FILE
