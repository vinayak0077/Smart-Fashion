-- @path: supabase/migrations/20261111000800_admin_support_rpcs.sql
-- Smart Fashion | Phase 8-G | admin support inbox functions (PLAN_P8_support 005)
-- Every browser function checks the permission itself (has_permission also needs the verified second factor, aal2).
--   admin_support_list(p_query jsonb)                   support.view   -> { total, counts, rows }
--   admin_support_get(p_request_id uuid)                support.view   -> { request, order, messages, assignees }
--   admin_support_assign(id, assignee)                  support.manage -> assign to an active staff member with support.view, or null to unassign
--   admin_support_set_priority(id, priority)            support.manage -> low | normal | high
--   admin_support_set_status(id, to_status)             support.manage -> open | pending_staff | pending_customer | resolved | closed (allowed moves only)
--   admin_support_add_note(id, note)                    support.manage -> PRIVATE internal note (support_messages.is_internal = true)
--   admin_support_reply_for(actor, id, body, email_ready) service_role ONLY. Called by the Edge Function admin-support-reply, which
--                                                       decides whether email is set up. It saves the reply, puts the request in
--                                                       "waiting for customer" and queues ONE email_outbox row only when email_ready is true.
-- Rules kept: internal notes are never part of anything a customer can read; a reply is shown as "emailed" only after the email worker
-- marked the outbox row sent (the details function reads the outbox status); every change writes an audit_log row with status words only
-- (no message text, no email address). No new tables and no new status words: the existing constraints of migration 20261031000900 apply.
-- Reuses private.customer_audit (migration 20261111000700) as the one audit writer.
-- Errors: FORBIDDEN, NOT_FOUND, VALIDATION_FAILED (same "CODE: text" style as the customers functions).
-- Safe to re-run (create or replace).

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_support_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q      jsonb := coalesce(p_query, '{}'::jsonb);
  v_search text  := left(btrim(coalesce(v_q->>'search', '')), 80);
  v_pat    text;
  v_filter text  := coalesce(nullif(v_q->>'filter', ''), 'all');
  v_cat    text  := coalesce(nullif(v_q->>'category', ''), 'all');
  v_sort   text  := coalesce(nullif(v_q->>'sort', ''), 'last_message_at');
  v_dir    text  := case when v_q->>'direction' = 'asc' then 'asc' else 'desc' end;
  v_page   int   := case when v_q->>'page' ~ '^[0-9]{1,6}$' then greatest((v_q->>'page')::int, 1) else 1 end;
  v_size   int   := case when v_q->>'page_size' ~ '^[0-9]{1,5}$' then least(greatest((v_q->>'page_size')::int, 1), 5000) else 25 end;
  v_off    int;
  v_result jsonb;
begin
  if not public.has_permission('support.view') then
    raise exception 'FORBIDDEN: you cannot view support requests' using errcode = '42501';
  end if;
  if v_filter not in ('all', 'unresolved', 'open', 'pending_staff', 'pending_customer', 'resolved', 'closed', 'unassigned', 'mine') then
    v_filter := 'all';
  end if;
  if v_cat not in ('all', 'general', 'order', 'payment', 'shipping', 'return', 'product', 'account', 'other') then
    v_cat := 'all';
  end if;
  if v_sort not in ('last_message_at', 'created_at', 'ticket_number', 'name', 'status', 'priority', 'category') then
    v_sort := 'last_message_at';
  end if;
  v_off := (v_page - 1) * v_size;
  v_pat := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  with base as (
    select r.id, r.ticket_number, r.name, r.email, r.subject, r.category, r.status, r.priority, r.assigned_to,
           r.order_id, r.user_id, r.created_at, r.last_message_at,
           (select sm.display_name from public.staff_members sm where sm.user_id = r.assigned_to) as assignee_name,
           o.order_number,
           (select count(*) from public.support_messages m where m.request_id = r.id and not m.is_internal)::int as message_count
      from public.support_requests r
      left join public.orders o on o.id = r.order_id
     where (v_search = '' or r.ticket_number ilike v_pat or r.name ilike v_pat or r.email ilike v_pat or r.subject ilike v_pat)
       and (v_cat = 'all' or r.category = v_cat)
  ), matched as (
    select b.* from base b
     where case v_filter
             when 'all' then true
             when 'unresolved' then b.status in ('open', 'pending_staff', 'pending_customer')
             when 'unassigned' then b.assigned_to is null and b.status not in ('resolved', 'closed')
             when 'mine' then b.assigned_to = auth.uid()
             else b.status = v_filter
           end
  ), ranked as (
    select m.*,
           row_number() over (
             order by
               case when v_sort = 'last_message_at' and v_dir = 'asc' then m.last_message_at end asc,
               case when v_sort = 'last_message_at' and v_dir = 'desc' then m.last_message_at end desc,
               case when v_sort = 'created_at' and v_dir = 'asc' then m.created_at end asc,
               case when v_sort = 'created_at' and v_dir = 'desc' then m.created_at end desc,
               case when v_sort = 'ticket_number' and v_dir = 'asc' then m.ticket_number end asc,
               case when v_sort = 'ticket_number' and v_dir = 'desc' then m.ticket_number end desc,
               case when v_sort = 'name' and v_dir = 'asc' then lower(m.name) end asc,
               case when v_sort = 'name' and v_dir = 'desc' then lower(m.name) end desc,
               case when v_sort = 'status' and v_dir = 'asc' then m.status end asc,
               case when v_sort = 'status' and v_dir = 'desc' then m.status end desc,
               case when v_sort = 'category' and v_dir = 'asc' then m.category end asc,
               case when v_sort = 'category' and v_dir = 'desc' then m.category end desc,
               case when v_sort = 'priority' and v_dir = 'asc' then (case m.priority when 'low' then 1 when 'normal' then 2 else 3 end) end asc,
               case when v_sort = 'priority' and v_dir = 'desc' then (case m.priority when 'low' then 1 when 'normal' then 2 else 3 end) end desc,
               m.created_at desc, m.id
           ) as rn
      from matched m
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'counts', (select jsonb_build_object(
                 'all', count(*),
                 'unresolved', count(*) filter (where status in ('open', 'pending_staff', 'pending_customer')),
                 'open', count(*) filter (where status = 'open'),
                 'pending_staff', count(*) filter (where status = 'pending_staff'),
                 'pending_customer', count(*) filter (where status = 'pending_customer'),
                 'resolved', count(*) filter (where status = 'resolved'),
                 'closed', count(*) filter (where status = 'closed'),
                 'unassigned', count(*) filter (where assigned_to is null and status not in ('resolved', 'closed')),
                 'mine', count(*) filter (where assigned_to = auth.uid()))
               from base),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'ticket_number', r.ticket_number, 'name', r.name, 'email', r.email, 'subject', r.subject,
                 'category', r.category, 'status', r.status, 'priority', r.priority, 'assigned_to', r.assigned_to,
                 'assignee_name', r.assignee_name, 'order_id', r.order_id, 'order_number', r.order_number,
                 'created_at', r.created_at, 'last_message_at', r.last_message_at, 'message_count', r.message_count,
                 'is_guest', (r.user_id is null)) order by r.rn)
               from ranked r where r.rn > v_off and r.rn <= v_off + v_size), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_support_get(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req jsonb;
  v_order jsonb;
begin
  if not public.has_permission('support.view') then
    raise exception 'FORBIDDEN: you cannot view support requests' using errcode = '42501';
  end if;
  select jsonb_build_object(
           'id', r.id, 'ticket_number', r.ticket_number, 'name', r.name, 'email', r.email, 'phone', r.phone,
           'subject', r.subject, 'category', r.category, 'status', r.status, 'priority', r.priority,
           'assigned_to', r.assigned_to,
           'assignee_name', (select sm.display_name from public.staff_members sm where sm.user_id = r.assigned_to),
           'order_id', r.order_id, 'customer_id', r.user_id, 'is_guest', (r.user_id is null),
           'created_at', r.created_at, 'last_message_at', r.last_message_at, 'is_demo', r.is_demo),
         (select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'total_minor', o.total_minor,
                                    'order_status', o.order_status, 'payment_status', o.payment_status)
            from public.orders o where o.id = r.order_id)
    into v_req, v_order
    from public.support_requests r where r.id = p_request_id;
  if v_req is null then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'request', v_req,
    'order', v_order,
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', m.id, 'author_type', m.author_type,
                  'author_name', case when m.author_type = 'staff'
                                      then (select sm.display_name from public.staff_members sm where sm.user_id = m.author_id) end,
                  'body', m.body, 'is_internal', m.is_internal,
                  'attachment_names', (select coalesce(jsonb_agg(regexp_replace(p, '^.*/', '')), '[]'::jsonb) from unnest(m.attachment_paths) as p),
                  'email_status', case when m.author_type = 'staff' and not m.is_internal then
                                    coalesce((select case e.status when 'sent' then 'sent' when 'failed' then 'failed'
                                                                   when 'skipped' then 'not_sent' else 'queued' end
                                                from public.email_outbox e where e.dedupe_key = 'support_reply:' || m.id::text),
                                             m.email_status)
                                  else m.email_status end,
                  'created_at', m.created_at) order by m.created_at, m.id)
                from public.support_messages m where m.request_id = p_request_id), '[]'::jsonb),
    'assignees', coalesce((select jsonb_agg(jsonb_build_object('id', x.user_id, 'name', x.display_name) order by x.display_name)
                from (select distinct sm.user_id, sm.display_name
                        from public.staff_members sm
                        join public.role_permissions rp on rp.role_id = sm.role_id
                       where sm.is_active and rp.permission_key = 'support.view') x), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_support_assign(p_request_id uuid, p_assignee uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old  uuid;
  v_demo boolean;
begin
  if not public.has_permission('support.manage') then
    raise exception 'FORBIDDEN: you cannot change support requests' using errcode = '42501';
  end if;
  select r.assigned_to, r.is_demo into v_old, v_demo from public.support_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;
  if p_assignee is not null and not exists (
       select 1 from public.staff_members sm
         join public.role_permissions rp on rp.role_id = sm.role_id
        where sm.user_id = p_assignee and sm.is_active and rp.permission_key = 'support.view') then
    raise exception 'VALIDATION_FAILED: choose an active staff member who can view support requests' using errcode = '22023';
  end if;
  if v_old is not distinct from p_assignee then
    return jsonb_build_object('request_id', p_request_id, 'assigned_to', p_assignee, 'changed', false);
  end if;
  update public.support_requests set assigned_to = p_assignee where id = p_request_id;
  perform private.customer_audit(auth.uid(), 'update', 'support_requests', p_request_id::text,
                                 jsonb_build_object('before', jsonb_build_object('assigned', v_old is not null),
                                                    'after', jsonb_build_object('assigned', p_assignee is not null)), v_demo);
  return jsonb_build_object('request_id', p_request_id, 'assigned_to', p_assignee, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_support_set_priority(p_request_id uuid, p_priority text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old  text;
  v_demo boolean;
begin
  if not public.has_permission('support.manage') then
    raise exception 'FORBIDDEN: you cannot change support requests' using errcode = '42501';
  end if;
  if p_priority is null or p_priority not in ('low', 'normal', 'high') then
    raise exception 'VALIDATION_FAILED: choose low, normal or high' using errcode = '22023';
  end if;
  select r.priority, r.is_demo into v_old, v_demo from public.support_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;
  if v_old = p_priority then
    return jsonb_build_object('request_id', p_request_id, 'priority', p_priority, 'changed', false);
  end if;
  update public.support_requests set priority = p_priority where id = p_request_id;
  perform private.customer_audit(auth.uid(), 'update', 'support_requests', p_request_id::text,
                                 jsonb_build_object('before', jsonb_build_object('priority', v_old),
                                                    'after', jsonb_build_object('priority', p_priority)), v_demo);
  return jsonb_build_object('request_id', p_request_id, 'priority', p_priority, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Allowed moves (the same table as src/admin/lib/support-model.js STATUS_MOVES).
create or replace function public.admin_support_set_status(p_request_id uuid, p_to_status text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_from text;
  v_demo boolean;
  v_ok   boolean;
begin
  if not public.has_permission('support.manage') then
    raise exception 'FORBIDDEN: you cannot change support requests' using errcode = '42501';
  end if;
  select r.status, r.is_demo into v_from, v_demo from public.support_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;
  v_ok := case v_from
            when 'open' then p_to_status in ('pending_customer', 'resolved', 'closed')
            when 'pending_staff' then p_to_status in ('pending_customer', 'resolved', 'closed')
            when 'pending_customer' then p_to_status in ('pending_staff', 'resolved', 'closed')
            when 'resolved' then p_to_status in ('open', 'closed')
            when 'closed' then p_to_status = 'open'
            else false
          end;
  if not coalesce(v_ok, false) then
    raise exception 'VALIDATION_FAILED: this request cannot be moved to that status' using errcode = '22023';
  end if;
  update public.support_requests set status = p_to_status where id = p_request_id;
  perform private.customer_audit(auth.uid(), 'update', 'support_requests', p_request_id::text,
                                 jsonb_build_object('before', jsonb_build_object('status', v_from),
                                                    'after', jsonb_build_object('status', p_to_status)), v_demo);
  return jsonb_build_object('request_id', p_request_id, 'from_status', v_from, 'to_status', p_to_status, 'changed', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- A PRIVATE note. It does not change the status or last_message_at (the customer is not told anything).
create or replace function public.admin_support_add_note(p_request_id uuid, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := btrim(coalesce(p_note, ''));
  v_demo boolean;
  v_id   uuid;
begin
  if not public.has_permission('support.manage') then
    raise exception 'FORBIDDEN: you cannot change support requests' using errcode = '42501';
  end if;
  if length(v_note) < 1 or length(v_note) > 2000 then
    raise exception 'VALIDATION_FAILED: the note needs 1 to 2000 characters' using errcode = '22023';
  end if;
  select r.is_demo into v_demo from public.support_requests r where r.id = p_request_id;
  if not found then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;
  insert into public.support_messages (request_id, author_type, author_id, body, is_internal, email_status, is_demo)
  values (p_request_id, 'staff', auth.uid(), v_note, true, 'not_applicable', v_demo)
  returning id into v_id;
  perform private.customer_audit(auth.uid(), 'insert', 'support_notes', p_request_id::text,
                                 jsonb_build_object('before', '{}'::jsonb, 'after', jsonb_build_object('message_id', v_id)), v_demo);
  return jsonb_build_object('request_id', p_request_id, 'message_id', v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- A reply to the customer. Only the Edge Function admin-support-reply (service_role) calls this. The actor is checked here
-- against the staff tables; the second factor was checked by the Edge Function. p_email_ready is true only when the function
-- found the email provider configured: then ONE email_outbox row is queued (the worker sends it and marks it sent or failed).
-- When false the reply is still saved (a signed-in customer can read it in their account) and is marked "not_sent".
create or replace function public.admin_support_reply_for(p_actor uuid, p_request_id uuid, p_body text, p_email_ready boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_req  record;
  v_id   uuid;
  v_mail text;
begin
  if p_actor is null or not exists (
       select 1 from public.staff_members sm
         join public.role_permissions rp on rp.role_id = sm.role_id
        where sm.user_id = p_actor and sm.is_active and rp.permission_key = 'support.manage') then
    raise exception 'FORBIDDEN: you cannot change support requests' using errcode = '42501';
  end if;
  if length(v_body) < 2 or length(v_body) > 5000 then
    raise exception 'VALIDATION_FAILED: the reply needs 2 to 5000 characters' using errcode = '22023';
  end if;
  select r.id, r.ticket_number, r.user_id, r.email, r.status, r.is_demo into v_req
    from public.support_requests r where r.id = p_request_id for update;
  if not found then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;
  if v_req.status = 'closed' then
    raise exception 'VALIDATION_FAILED: this request is closed. Reopen it before replying.' using errcode = '22023';
  end if;
  v_mail := case when coalesce(p_email_ready, false) then 'queued' else 'not_sent' end;

  insert into public.support_messages (request_id, author_type, author_id, body, is_internal, email_status, is_demo)
  values (p_request_id, 'staff', p_actor, v_body, false, v_mail, v_req.is_demo)
  returning id into v_id;

  if v_mail = 'queued' then
    insert into public.email_outbox (template, to_email, to_user_id, payload, dedupe_key, is_demo)
    values ('support_reply', v_req.email, v_req.user_id,
            jsonb_build_object('ticket_number', v_req.ticket_number, 'body', v_body),
            'support_reply:' || v_id::text, v_req.is_demo);
  end if;

  update public.support_requests set status = 'pending_customer', last_message_at = now() where id = p_request_id;
  perform private.customer_audit(p_actor, 'insert', 'support_notes', p_request_id::text,
                                 jsonb_build_object('before', jsonb_build_object('status', v_req.status),
                                                    'after', jsonb_build_object('status', 'pending_customer', 'message_id', v_id, 'email', v_mail)),
                                 v_req.is_demo);
  return jsonb_build_object('request_id', p_request_id, 'message_id', v_id, 'status', 'pending_customer', 'email_status', v_mail);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.admin_support_list(jsonb) from public, anon;
revoke all on function public.admin_support_get(uuid) from public, anon;
revoke all on function public.admin_support_assign(uuid, uuid) from public, anon;
revoke all on function public.admin_support_set_priority(uuid, text) from public, anon;
revoke all on function public.admin_support_set_status(uuid, text) from public, anon;
revoke all on function public.admin_support_add_note(uuid, text) from public, anon;
revoke all on function public.admin_support_reply_for(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_support_list(jsonb) to authenticated;
grant execute on function public.admin_support_get(uuid) to authenticated;
grant execute on function public.admin_support_assign(uuid, uuid) to authenticated;
grant execute on function public.admin_support_set_priority(uuid, text) to authenticated;
grant execute on function public.admin_support_set_status(uuid, text) to authenticated;
grant execute on function public.admin_support_add_note(uuid, text) to authenticated;
grant execute on function public.admin_support_reply_for(uuid, uuid, text, boolean) to service_role;

-- END OF FILE
