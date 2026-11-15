-- Smart Fashion | Phase 1 step 4 | email outbox worker functions (used by the send-email Edge Function)
-- email_outbox_claim   : takes up to N due emails for sending, safely when two workers run at once (no email is taken twice).
-- email_outbox_complete: records what happened (sent / retry later / failed for good / skipped).
-- Server only (service_role). At most 5 attempts per email. A row stuck in 'sending' for 10 minutes (worker crashed) is picked up again.

create or replace function public.email_outbox_claim(p_limit integer default 10)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_rows jsonb;
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 25));
begin
  -- A worker that crashed on its last attempt: give up on that email instead of leaving it stuck.
  update public.email_outbox
     set status = 'failed',
         last_error = coalesce(last_error, 'The worker stopped before finishing.')
   where status = 'sending' and updated_at < now() - interval '10 minutes' and attempts >= 5;

  with picked as (
    select id
      from public.email_outbox
     where (status in ('queued', 'failed') and next_attempt_at <= now() and attempts < 5)
        or (status = 'sending' and updated_at < now() - interval '10 minutes' and attempts < 5)
     order by next_attempt_at
     limit v_limit
     for update skip locked
  ),
  claimed as (
    update public.email_outbox o
       set status = 'sending', attempts = o.attempts + 1
      from picked
     where o.id = picked.id
    returning o.id, o.template, o.to_email, o.payload, o.attempts, o.related_order_id
  )
  select coalesce(jsonb_agg(to_jsonb(claimed)), '[]'::jsonb) into v_rows from claimed;

  return v_rows;
end;
$$;

create or replace function public.email_outbox_complete(
  p_id      uuid,
  p_outcome text,      -- 'sent' | 'retry' | 'failed' | 'skipped'
  p_error   text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'skipped') then
    raise exception 'VALIDATION_FAILED: Unknown email outcome.';
  end if;

  if p_outcome = 'sent' then
    update public.email_outbox
       set status = 'sent', sent_at = now(), last_error = null
     where id = p_id and status = 'sending';
  elsif p_outcome = 'retry' then
    -- waits 5, 20, 45, 80 minutes after attempts 1, 2, 3, 4
    update public.email_outbox
       set status = 'failed',
           next_attempt_at = now() + (attempts * attempts * interval '5 minutes'),
           last_error = left(coalesce(p_error, 'The email could not be sent.'), 300)
     where id = p_id and status = 'sending';
  elsif p_outcome = 'failed' then
    update public.email_outbox
       set status = 'failed',
           attempts = greatest(attempts, 5),
           last_error = left(coalesce(p_error, 'The email could not be sent.'), 300)
     where id = p_id and status = 'sending';
  else
    update public.email_outbox
       set status = 'skipped',
           last_error = left(coalesce(p_error, 'Skipped.'), 300)
     where id = p_id and status = 'sending';
  end if;

  return jsonb_build_object('updated', found);
end;
$$;

revoke all on function public.email_outbox_claim(integer) from public, anon, authenticated;
revoke all on function public.email_outbox_complete(uuid, text, text) from public, anon, authenticated;
grant execute on function public.email_outbox_claim(integer) to service_role;
grant execute on function public.email_outbox_complete(uuid, text, text) to service_role;

-- END OF FILE
