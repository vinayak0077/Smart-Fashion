-- Smart Fashion | Phase 6 | 045 support functions (PLAN_P6 045)
-- create_ticket_tx : opens a ticket (guest or signed in) with its first message. Safe to call twice with the same idempotency key.
-- reply_ticket_tx  : a signed-in customer adds a message to THEIR OWN ticket.
-- Both are SERVER ONLY (EXECUTE for service_role). The Edge Function (020, 021) does CAPTCHA, rate limiting and the sign-in check first.
-- Ticket numbers come from the column default (TK-100001 ...), see 20261031002000_number_sequences.sql.
-- Errors: VALIDATION_FAILED (bad input, closed ticket), NOT_FOUND (no such ticket, or not yours).
-- Re-runnable: create or replace.

create or replace function public.create_ticket_tx(
  p_idempotency_key  uuid,
  p_user_id          uuid,
  p_name             text,
  p_email            text,
  p_phone            text,
  p_subject          text,
  p_category         text,
  p_order_number     text,
  p_body             text,
  p_attachment_paths text[] default '{}'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name     text := btrim(coalesce(p_name, ''));
  v_email    text := lower(btrim(coalesce(p_email, '')));
  v_phone    text := nullif(btrim(coalesce(p_phone, '')), '');
  v_subject  text := btrim(coalesce(p_subject, ''));
  v_body     text := btrim(coalesce(p_body, ''));
  v_paths    text[] := coalesce(p_attachment_paths, '{}');
  v_order_id uuid;
  v_order    record;
  v_ticket   record;
  v_path     text;
begin
  if p_idempotency_key is null then
    raise exception 'VALIDATION_FAILED: missing request key' using errcode = '22023';
  end if;
  if length(v_name) < 1 or length(v_name) > 100 then
    raise exception 'VALIDATION_FAILED: please enter your name' using errcode = '22023';
  end if;
  if position('@' in v_email) < 2 or length(v_email) > 254 then
    raise exception 'VALIDATION_FAILED: please enter a valid email' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9 ()-]{7,20}$' then
    raise exception 'VALIDATION_FAILED: please enter a valid phone number' using errcode = '22023';
  end if;
  if length(v_subject) < 1 or length(v_subject) > 200 then
    raise exception 'VALIDATION_FAILED: the subject must be 1 to 200 characters' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('general','order','payment','shipping','return','product','account','other') then
    raise exception 'VALIDATION_FAILED: unknown request category' using errcode = '22023';
  end if;
  if length(v_body) < 10 or length(v_body) > 2000 then
    raise exception 'VALIDATION_FAILED: the message must be 10 to 2000 characters' using errcode = '22023';
  end if;
  if coalesce(array_length(v_paths, 1), 0) > 3 then
    raise exception 'VALIDATION_FAILED: at most 3 attachments' using errcode = '22023';
  end if;
  foreach v_path in array v_paths loop
    if v_path is null or length(v_path) > 300 or position('..' in v_path) > 0 then
      raise exception 'VALIDATION_FAILED: attachment is not valid' using errcode = '22023';
    end if;
  end loop;

  -- Same key again: return the ticket that already exists.
  select r.id, r.ticket_number into v_ticket from public.support_requests r where r.idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ticket_id', v_ticket.id, 'ticket_number', v_ticket.ticket_number, 'created', false);
  end if;

  -- Link an order only when it really belongs to this person. Otherwise stay silent (order numbers must not be probed).
  if nullif(btrim(coalesce(p_order_number, '')), '') is not null then
    select o.id, o.user_id, o.contact_email into v_order
    from public.orders o where o.order_number = upper(btrim(p_order_number));
    if found then
      if (p_user_id is not null and v_order.user_id = p_user_id)
         or (p_user_id is null and lower(v_order.contact_email) = v_email) then
        v_order_id := v_order.id;
      end if;
    end if;
  end if;

  insert into public.support_requests (user_id, order_id, name, email, phone, subject, category, status, idempotency_key)
  values (p_user_id, v_order_id, v_name, v_email, v_phone, v_subject, p_category, 'open', p_idempotency_key)
  on conflict (idempotency_key) do nothing
  returning id, ticket_number into v_ticket;

  if v_ticket.id is null then
    -- A parallel call with the same key won the race.
    select r.id, r.ticket_number into v_ticket from public.support_requests r where r.idempotency_key = p_idempotency_key;
    return jsonb_build_object('ticket_id', v_ticket.id, 'ticket_number', v_ticket.ticket_number, 'created', false);
  end if;

  insert into public.support_messages (request_id, author_type, author_id, body, attachment_paths)
  values (v_ticket.id, 'customer', p_user_id, v_body, v_paths);

  insert into public.notifications (type, title, body, severity, required_permission, order_id, entity_type, entity_id)
  values ('support_request', 'New support request ' || v_ticket.ticket_number, left(v_subject, 200), 'info',
          'support.view', v_order_id, 'support_request', v_ticket.id::text);

  return jsonb_build_object('ticket_id', v_ticket.id, 'ticket_number', v_ticket.ticket_number, 'created', true);
end;
$$;

create or replace function public.reply_ticket_tx(
  p_ticket_id        uuid,
  p_user_id          uuid,
  p_body             text,
  p_attachment_paths text[] default '{}'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_body    text := btrim(coalesce(p_body, ''));
  v_paths   text[] := coalesce(p_attachment_paths, '{}');
  v_ticket  record;
  v_msg_id  uuid;
  v_path    text;
begin
  if p_user_id is null then
    raise exception 'FORBIDDEN: please sign in' using errcode = '42501';
  end if;
  if length(v_body) < 2 or length(v_body) > 2000 then
    raise exception 'VALIDATION_FAILED: the reply must be 2 to 2000 characters' using errcode = '22023';
  end if;
  if coalesce(array_length(v_paths, 1), 0) > 3 then
    raise exception 'VALIDATION_FAILED: at most 3 attachments' using errcode = '22023';
  end if;
  foreach v_path in array v_paths loop
    if v_path is null or length(v_path) > 300 or position('..' in v_path) > 0 then
      raise exception 'VALIDATION_FAILED: attachment is not valid' using errcode = '22023';
    end if;
  end loop;

  select r.id, r.user_id, r.status, r.ticket_number, r.order_id into v_ticket
  from public.support_requests r where r.id = p_ticket_id for update;
  -- Not found and "not yours" look the same.
  if not found or v_ticket.user_id is distinct from p_user_id then
    raise exception 'NOT_FOUND: request not found' using errcode = 'P0002';
  end if;
  if v_ticket.status = 'closed' then
    raise exception 'VALIDATION_FAILED: this request is closed. Please open a new one.' using errcode = '22023';
  end if;

  insert into public.support_messages (request_id, author_type, author_id, body, attachment_paths)
  values (p_ticket_id, 'customer', p_user_id, v_body, v_paths)
  returning id into v_msg_id;

  update public.support_requests r
     set status = 'pending_staff', last_message_at = now()
   where r.id = p_ticket_id;

  insert into public.notifications (type, title, body, severity, required_permission, order_id, entity_type, entity_id)
  values ('support_reply', 'Customer replied on ' || v_ticket.ticket_number, null, 'info',
          'support.view', v_ticket.order_id, 'support_request', p_ticket_id::text);

  return jsonb_build_object('ticket_id', p_ticket_id, 'message_id', v_msg_id, 'status', 'pending_staff');
end;
$$;

revoke all on function public.create_ticket_tx(uuid, uuid, text, text, text, text, text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.reply_ticket_tx(uuid, uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.create_ticket_tx(uuid, uuid, text, text, text, text, text, text, text, text[]) to service_role;
grant execute on function public.reply_ticket_tx(uuid, uuid, text, text[]) to service_role;

-- END OF FILE
