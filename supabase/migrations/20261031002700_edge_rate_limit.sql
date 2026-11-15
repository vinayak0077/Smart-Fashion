-- Smart Fashion | Phase 1 step 4 | edge_rate_limit
-- Used by Edge Functions (coupon check, guest order lookup, order creation, ...) to count requests per caller.
-- Fixed time windows: all hits in the same window share one rate_limits row (bucket + key_hash + window_start).
-- key_hash is a hash made by the Edge Function (never an IP address or email in clear text).
-- Server only (service_role). Old rows are deleted by the daily cleanup job from migration 002600.
-- Safe to re-run.

create or replace function public.edge_rate_limit(
  p_bucket         text,
  p_key_hash       text,
  p_max            integer,
  p_window_seconds integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_hits  integer;
  v_left  integer;
begin
  if p_bucket is null or p_bucket !~ '^[a-z0-9_.:-]{1,60}$' then
    raise exception 'VALIDATION_FAILED: bad bucket' using errcode = '22023';
  end if;
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{16,128}$' then
    raise exception 'VALIDATION_FAILED: bad key' using errcode = '22023';
  end if;
  if p_max is null or p_max < 1 or p_max > 100000 then
    raise exception 'VALIDATION_FAILED: bad limit' using errcode = '22023';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'VALIDATION_FAILED: bad window' using errcode = '22023';
  end if;

  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits as rl (bucket, key_hash, window_start, hits)
  values (p_bucket, p_key_hash, v_start, 1)
  on conflict (bucket, key_hash, window_start)
  do update set hits = rl.hits + 1
  returning rl.hits into v_hits;

  v_left := greatest(ceil(extract(epoch from (v_start + (p_window_seconds * interval '1 second') - now())))::integer, 1);

  return jsonb_build_object(
    'allowed', v_hits <= p_max,
    'hits', v_hits,
    'limit', p_max,
    'retry_after_seconds', case when v_hits <= p_max then 0 else v_left end);
end;
$$;

revoke all on function public.edge_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.edge_rate_limit(text, text, integer, integer) to service_role;

-- END OF FILE
