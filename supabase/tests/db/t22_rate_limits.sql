-- @path: supabase/tests/db/t22_rate_limits.sql
-- Smart Fashion | Phase 9 | t22 rate limits
-- Checks that public.edge_rate_limit() refuses callers after the limit, using the same numbers as the
-- coupon check, guest order lookup and contact/support form. It uses its own test buckets (prefix test.t22)
-- and rolls everything back at the end.
-- HOW TO RUN: paste the whole file into the Supabase SQL Editor and press Run.
-- EXPECT: a red error whose text starts with "ALL 38 CHECKS PASSED". That error is on purpose (it undoes the test rows).
-- If you see "FAILED", copy that text to me.
-- NOT covered here: password reset. Supabase Auth sends and limits those emails itself
-- (Dashboard > Authentication > Rate Limits). Check that value by hand and write it in LAUNCH_CHECKLIST.md.

do $$
declare
  n          integer := 0;
  r          jsonb;
  i          integer;
  k1         text := repeat('a1', 16);
  k2         text := repeat('b2', 16);
  k3         text := repeat('c3', 16);
  k4         text := repeat('d4', 16);
  k5         text := repeat('e5', 16);
  v_rows     integer;
  v_failed   boolean;
  v_state    text;
  v_cfg      text[];
begin

  -- ---------- 1. Coupon check: 20 per 600 seconds ----------
  for i in 1..20 loop
    r := public.edge_rate_limit('test.t22.coupon', k1, 20, 600);
    if (r->>'allowed')::boolean is not true then
      raise exception 'FAILED coupon: call % was refused but the limit is 20', i;
    end if;
  end loop;
  n := n + 1;  -- 1: first 20 calls allowed

  r := public.edge_rate_limit('test.t22.coupon', k1, 20, 600);
  if (r->>'allowed')::boolean is not false then
    raise exception 'FAILED coupon: call 21 should be refused';
  end if;
  n := n + 1;  -- 2: 21st refused

  if (r->>'retry_after_seconds')::integer < 1 or (r->>'retry_after_seconds')::integer > 600 then
    raise exception 'FAILED coupon: retry_after_seconds should be 1..600, got %', r->>'retry_after_seconds';
  end if;
  n := n + 1;  -- 3: retry time sane

  r := public.edge_rate_limit('test.t22.coupon', k1, 20, 600);
  if (r->>'allowed')::boolean is not false or (r->>'hits')::integer <> 22 then
    raise exception 'FAILED coupon: call 22 should still be refused with hits 22, got %', r;
  end if;
  n := n + 1;  -- 4: stays refused, keeps counting

  if (r->>'limit')::integer <> 20 then
    raise exception 'FAILED coupon: answer should show limit 20, got %', r->>'limit';
  end if;
  n := n + 1;  -- 5: limit reported

  -- ---------- 2. Guest order lookup: 20 per 3600 seconds per order number, 30 per 900 per IP ----------
  for i in 1..20 loop
    r := public.edge_rate_limit('test.t22.guest-order', k2, 20, 3600);
    if (r->>'allowed')::boolean is not true then
      raise exception 'FAILED guest order: call % was refused but the limit is 20', i;
    end if;
  end loop;
  n := n + 1;  -- 6

  r := public.edge_rate_limit('test.t22.guest-order', k2, 20, 3600);
  if (r->>'allowed')::boolean is not false then
    raise exception 'FAILED guest order: call 21 should be refused';
  end if;
  n := n + 1;  -- 7

  for i in 1..30 loop
    r := public.edge_rate_limit('test.t22.guest-ip', k3, 30, 900);
    if (r->>'allowed')::boolean is not true then
      raise exception 'FAILED guest IP: call % was refused but the limit is 30', i;
    end if;
  end loop;
  n := n + 1;  -- 8

  r := public.edge_rate_limit('test.t22.guest-ip', k3, 30, 900);
  if (r->>'allowed')::boolean is not false then
    raise exception 'FAILED guest IP: call 31 should be refused';
  end if;
  n := n + 1;  -- 9

  -- ---------- 3. Contact / support form: 5 per 3600 seconds per IP ----------
  for i in 1..5 loop
    r := public.edge_rate_limit('test.t22.contact', k4, 5, 3600);
    if (r->>'allowed')::boolean is not true then
      raise exception 'FAILED contact: call % was refused but the limit is 5', i;
    end if;
  end loop;
  n := n + 1;  -- 10

  r := public.edge_rate_limit('test.t22.contact', k4, 5, 3600);
  if (r->>'allowed')::boolean is not false then
    raise exception 'FAILED contact: call 6 should be refused';
  end if;
  n := n + 1;  -- 11

  -- ---------- 4. Callers and buckets do not affect each other ----------
  r := public.edge_rate_limit('test.t22.contact', k5, 5, 3600);
  if (r->>'allowed')::boolean is not true or (r->>'hits')::integer <> 1 then
    raise exception 'FAILED isolation: a different caller should start at 1 hit, got %', r;
  end if;
  n := n + 1;  -- 12: other caller unaffected

  r := public.edge_rate_limit('test.t22.other', k4, 5, 3600);
  if (r->>'allowed')::boolean is not true or (r->>'hits')::integer <> 1 then
    raise exception 'FAILED isolation: the same caller in another bucket should start at 1 hit, got %', r;
  end if;
  n := n + 1;  -- 13: other bucket unaffected

  r := public.edge_rate_limit('test.t22.other', k4, 5, 3600);
  if (r->>'allowed')::boolean is not true or (r->>'retry_after_seconds')::integer <> 0 then
    raise exception 'FAILED answer: an allowed call must show retry_after_seconds 0, got %', r;
  end if;
  n := n + 1;  -- 14: retry time is 0 when allowed

  -- ---------- 5. One row per window ----------
  select count(*) into v_rows from public.rate_limits
   where bucket = 'test.t22.coupon' and key_hash = k1;
  if v_rows <> 1 then
    raise exception 'FAILED rows: 22 hits in one window should be 1 row, found %', v_rows;
  end if;
  n := n + 1;  -- 15

  select hits into v_rows from public.rate_limits
   where bucket = 'test.t22.coupon' and key_hash = k1;
  if v_rows <> 22 then
    raise exception 'FAILED rows: the row should hold 22 hits, found %', v_rows;
  end if;
  n := n + 1;  -- 16

  -- ---------- 6. An old window does not count ----------
  insert into public.rate_limits (bucket, key_hash, window_start, hits)
  values ('test.t22.old', k5, now() - interval '3 hours', 999);
  r := public.edge_rate_limit('test.t22.old', k5, 5, 3600);
  if (r->>'allowed')::boolean is not true or (r->>'hits')::integer <> 1 then
    raise exception 'FAILED old window: hits from 3 hours ago must not count, got %', r;
  end if;
  n := n + 1;  -- 17

  -- ---------- 7. Bad input is refused ----------
  v_failed := false;
  begin perform public.edge_rate_limit('Bad Bucket', k1, 5, 60);
  exception when others then v_failed := true; get stacked diagnostics v_state = returned_sqlstate; end;
  if not v_failed or v_state <> '22023' then raise exception 'FAILED input: bad bucket name was not refused'; end if;
  n := n + 1;  -- 18

  v_failed := false;
  begin perform public.edge_rate_limit(null, k1, 5, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: empty bucket was not refused'; end if;
  n := n + 1;  -- 19

  v_failed := false;
  begin perform public.edge_rate_limit(repeat('a', 61), k1, 5, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: a 61 character bucket was not refused'; end if;
  n := n + 1;  -- 20

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', '203.0.113.9', 5, 60);
  exception when others then v_failed := true; get stacked diagnostics v_state = returned_sqlstate; end;
  if not v_failed or v_state <> '22023' then raise exception 'FAILED input: a plain IP address as key was not refused'; end if;
  n := n + 1;  -- 21: keys must be hashes

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', 'abc', 5, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: a too short key was not refused'; end if;
  n := n + 1;  -- 22

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', null, 5, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: an empty key was not refused'; end if;
  n := n + 1;  -- 23

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', k1, 0, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: limit 0 was not refused'; end if;
  n := n + 1;  -- 24

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', k1, 100001, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: limit 100001 was not refused'; end if;
  n := n + 1;  -- 25

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', k1, 5, 0);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: window 0 was not refused'; end if;
  n := n + 1;  -- 26

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', k1, 5, 86401);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: window 86401 was not refused'; end if;
  n := n + 1;  -- 27

  v_failed := false;
  begin perform public.edge_rate_limit('test.t22.x', k1, null, 60);
  exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAILED input: empty limit was not refused'; end if;
  n := n + 1;  -- 28

  -- bad input must not leave a row behind
  select count(*) into v_rows from public.rate_limits where bucket in ('Bad Bucket', 'test.t22.x');
  if v_rows <> 0 then
    raise exception 'FAILED input: refused calls left % row(s) in rate_limits', v_rows;
  end if;
  n := n + 1;  -- 29

  -- ---------- 8. Who may run it ----------
  if has_function_privilege('anon', 'public.edge_rate_limit(text,text,integer,integer)', 'execute') then
    raise exception 'FAILED access: anon must not be able to run edge_rate_limit';
  end if;
  n := n + 1;  -- 30

  if has_function_privilege('authenticated', 'public.edge_rate_limit(text,text,integer,integer)', 'execute') then
    raise exception 'FAILED access: authenticated users must not be able to run edge_rate_limit';
  end if;
  n := n + 1;  -- 31

  if not has_function_privilege('service_role', 'public.edge_rate_limit(text,text,integer,integer)', 'execute') then
    raise exception 'FAILED access: service_role must be able to run edge_rate_limit';
  end if;
  n := n + 1;  -- 32

  if has_table_privilege('anon', 'public.rate_limits', 'select')
     or has_table_privilege('authenticated', 'public.rate_limits', 'select')
     or has_table_privilege('anon', 'public.rate_limits', 'insert')
     or has_table_privilege('authenticated', 'public.rate_limits', 'insert') then
    raise exception 'FAILED access: the rate_limits table must not be readable or writable by anon or authenticated';
  end if;
  n := n + 1;  -- 33

  -- ---------- 9. Function settings ----------
  if not (select p.prosecdef from pg_proc p
           where p.oid = 'public.edge_rate_limit(text,text,integer,integer)'::regprocedure) then
    raise exception 'FAILED setup: edge_rate_limit should be security definer';
  end if;
  n := n + 1;  -- 34

  select p.proconfig into v_cfg from pg_proc p
   where p.oid = 'public.edge_rate_limit(text,text,integer,integer)'::regprocedure;
  if v_cfg is null or not exists (select 1 from unnest(v_cfg) c where c like 'search_path=%') then
    raise exception 'FAILED setup: edge_rate_limit should have a fixed search_path';
  end if;
  n := n + 1;  -- 35

  if not (select p.provolatile = 'v' from pg_proc p
           where p.oid = 'public.edge_rate_limit(text,text,integer,integer)'::regprocedure) then
    raise exception 'FAILED setup: edge_rate_limit must be volatile (it writes)';
  end if;
  n := n + 1;  -- 36

  -- ---------- 10. The answer has the four fields the Edge Functions read ----------
  r := public.edge_rate_limit('test.t22.shape', k5, 3, 60);
  if not (r ? 'allowed' and r ? 'hits' and r ? 'limit' and r ? 'retry_after_seconds') then
    raise exception 'FAILED answer: expected allowed, hits, limit, retry_after_seconds, got %', r;
  end if;
  n := n + 1;  -- 37

  -- a refusal in a short window gives a retry time that is no longer than the window
  perform public.edge_rate_limit('test.t22.short', k5, 1, 60);
  r := public.edge_rate_limit('test.t22.short', k5, 1, 60);
  if (r->>'allowed')::boolean is not false or (r->>'retry_after_seconds')::integer not between 1 and 60 then
    raise exception 'FAILED answer: a refusal in a 60 second window should say retry in 1..60 seconds, got %', r;
  end if;
  n := n + 1;  -- 38

  -- Undo every test row and report. The red error below is the success message.
  raise exception 'ALL % CHECKS PASSED (this red error is on purpose: it removes the test rows)', n;
end;
$$;

-- END OF FILE
