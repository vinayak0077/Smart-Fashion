-- Smart Fashion | Phase 1 step 3 part A | 001 rate-limit helper
-- A tiny helper used by quote_cart (next files) so a visitor cannot try thousands of coupon codes (PART 3.7).
-- Counts hits per (bucket, caller, time window) in public.rate_limits. The caller key is a hash, never a raw IP/email.
-- Lives in the `private` schema: the browser cannot call it directly.
-- Note: it WRITES a row, so the function that uses it must be called with POST (supabase-js .rpc() does this by default).

-- Who is calling? Signed-in user id, else the first IP in the x-forwarded-for header, else "unknown".
create or replace function private.caller_key()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_headers jsonb;
  v_ip      text;
begin
  if v_uid is not null then
    return 'u:' || v_uid::text;
  end if;
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), '');
  return 'ip:' || coalesce(v_ip, 'unknown');
end;
$$;

-- Records one hit and says whether the caller is still inside the limit.
-- true  = allowed (hits in this window <= p_max)
-- false = blocked
create or replace function private.check_rate_limit(
  p_bucket         text,
  p_key            text,
  p_max            integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_hash   text;
  v_hits   integer;
begin
  if p_max < 1 or p_window_seconds < 1 then
    raise exception 'VALIDATION_FAILED: invalid rate limit settings' using errcode = '22023';
  end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hash   := encode(sha256(convert_to(p_key, 'utf8')), 'hex');

  insert into public.rate_limits as rl (bucket, key_hash, window_start, hits)
  values (p_bucket, v_hash, v_window, 1)
  on conflict (bucket, key_hash, window_start)
  do update set hits = rl.hits + 1
  returning rl.hits into v_hits;

  return v_hits <= p_max;
end;
$$;

-- Nobody outside the database owner and server code may call these.
revoke all on function private.caller_key() from public;
revoke all on function private.check_rate_limit(text, text, integer, integer) from public;

-- END OF FILE
