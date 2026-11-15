-- @path: supabase/migrations/20261111001000_admin_reviews_rpcs.sql
-- Smart Fashion | Phase 8-I | reviews moderation for the admin (PART 7 section 11, D16)
-- Browser-callable, permission-checked functions (reviews.moderate + verified second factor, both inside has_permission):
--   admin_reviews_list(p_query jsonb)                          -> { total, counts, rows }
--   admin_review_get(p_id uuid)                                -> { review, product }
--   admin_review_moderate(p_id, p_to, p_reason, p_expected_version) -> { id, from_status, status, changed, version }
--   admin_review_add_note(p_id, p_note, p_expected_version)    -> { id, version }
-- Rules:
--   * States: pending / approved / hidden / rejected. Allowed moves:
--       pending -> approved | hidden | rejected;  approved -> hidden | rejected | pending;
--       hidden -> approved | rejected | pending;  rejected -> approved | pending.
--   * Hiding or rejecting needs a reason of 5 to 500 characters (saved as the staff note and in the audit entry).
--   * "Investigate" = a private staff note (1 to 1000 characters); the state does not change.
--   * The table has no version column: the "version" here is the updated_at time in microseconds (compared on every edit; D35).
--   * The product rating cache is recalculated by the existing trigger from APPROVED reviews only. Nothing here touches it.
--   * Customers are shown by name and order number, never by email. The staff note lives in reviews.moderation_note
--     (hidden from the browser by the grants of migration 20261106000200). A note or reason REPLACES the previous one.
-- Errors start with FORBIDDEN, NOT_FOUND, VALIDATION_FAILED or CONFLICT_VERSION.
-- ASSUMED, unchecked: audit_log columns actor_id, action, entity_type, entity_id, summary (see private.review_audit).

create or replace view private.admin_review_base as
select
  r.id,
  r.product_id,
  p.name                                                   as product_name,
  p.slug                                                   as product_slug,
  r.rating,
  r.title,
  r.body,
  r.status,
  coalesce(nullif(btrim(pr.full_name), ''), 'Customer')    as customer_name,
  o.order_number,
  r.created_at,
  r.updated_at,
  r.edited_at,
  r.moderated_at,
  r.moderation_note                                        as staff_note,
  (extract(epoch from r.updated_at) * 1000000)::bigint     as version,
  r.is_demo
from public.reviews r
join public.products p on p.id = r.product_id
left join public.profiles pr on pr.id = r.user_id
left join public.order_items oi on oi.id = r.order_item_id
left join public.orders o on o.id = oi.order_id;

revoke all on private.admin_review_base from public, anon, authenticated;

-- One audit row per moderation (staff only table).
create or replace function private.review_audit(p_action text, p_id uuid, p_summary jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_log (actor_id, action, entity_type, entity_id, summary)
  values (auth.uid(), p_action, 'reviews', p_id, p_summary);
end;
$$;
revoke all on function private.review_audit(text, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
create or replace function public.admin_reviews_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q      jsonb   := coalesce(p_query, '{}'::jsonb);
  v_search text    := left(btrim(coalesce(v_q ->> 'search', '')), 80);
  v_filter text    := coalesce(v_q ->> 'filter', 'all');
  v_sort   text    := coalesce(v_q ->> 'sort', 'created_at');
  v_dir    text    := case when lower(coalesce(v_q ->> 'direction', 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_page   integer := greatest(coalesce(nullif(v_q ->> 'page', '')::integer, 1), 1);
  v_size   integer := least(greatest(coalesce(nullif(v_q ->> 'page_size', '')::integer, 25), 1), 5000);
  v_full   boolean := coalesce((v_q ->> 'full_body')::boolean, false);
  v_like   text;
  v_order  text;
  v_total  integer;
  v_rows   jsonb;
  v_counts jsonb;
begin
  if not public.has_permission('reviews.moderate') then
    raise exception 'FORBIDDEN: you cannot moderate reviews' using errcode = '42501';
  end if;
  if v_filter not in ('all', 'pending', 'approved', 'hidden', 'rejected', 'low_rating') then
    v_filter := 'all';
  end if;
  v_order := case v_sort
    when 'rating'   then 'b.rating'
    when 'status'   then 'b.status'
    when 'product'  then 'lower(b.product_name)'
    when 'customer' then 'lower(b.customer_name)'
    else 'b.created_at' end;
  v_like := '%' || replace(replace(replace(lower(v_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';

  select count(*) into v_total
  from private.admin_review_base b
  where (v_filter = 'all' or b.status = v_filter or (v_filter = 'low_rating' and b.rating <= 2))
    and (v_search = ''
         or lower(b.product_name) like v_like
         or lower(coalesce(b.title, '')) like v_like
         or lower(b.customer_name) like v_like
         or lower(coalesce(b.order_number, '')) like v_like);

  execute format($f$
    select coalesce(jsonb_agg(
             (to_jsonb(t) - 'rn') || case when $4 then '{}'::jsonb else jsonb_build_object('body', left(t.body, 600)) end
             order by t.rn), '[]'::jsonb)
    from (
      select b.*, row_number() over (order by %s %s nulls last, b.created_at desc, b.id) as rn
      from private.admin_review_base b
      where ($1 = 'all' or b.status = $1 or ($1 = 'low_rating' and b.rating <= 2))
        and ($2 = ''
             or lower(b.product_name) like $3
             or lower(coalesce(b.title, '')) like $3
             or lower(b.customer_name) like $3
             or lower(coalesce(b.order_number, '')) like $3)
    ) t
    where t.rn > $5 and t.rn <= $6
  $f$, v_order, v_dir)
  into v_rows
  using v_filter, v_search, v_like, v_full, (v_page - 1) * v_size, v_page * v_size;

  select jsonb_build_object(
    'all',      count(*),
    'pending',  count(*) filter (where status = 'pending'),
    'approved', count(*) filter (where status = 'approved'),
    'hidden',   count(*) filter (where status = 'hidden'),
    'rejected', count(*) filter (where status = 'rejected'))
  into v_counts
  from private.admin_review_base;

  return jsonb_build_object('total', v_total, 'counts', v_counts, 'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_review_get(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_review  jsonb;
  v_product jsonb;
begin
  if not public.has_permission('reviews.moderate') then
    raise exception 'FORBIDDEN: you cannot moderate reviews' using errcode = '42501';
  end if;
  select to_jsonb(b) into v_review from private.admin_review_base b where b.id = p_id;
  if v_review is null then
    raise exception 'NOT_FOUND: review not found' using errcode = 'P0002';
  end if;
  select jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug,
                            'rating_avg', p.rating_avg, 'rating_count', p.rating_count)
    into v_product
  from public.products p where p.id = (v_review ->> 'product_id')::uuid;
  return jsonb_build_object('review', v_review, 'product', v_product);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_review_moderate(
  p_id               uuid,
  p_to               text,
  p_reason           text   default null,
  p_expected_version bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_to     text := lower(btrim(coalesce(p_to, '')));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_rev    record;
  v_new    timestamptz;
begin
  if not public.has_permission('reviews.moderate') then
    raise exception 'FORBIDDEN: you cannot moderate reviews' using errcode = '42501';
  end if;
  if v_to not in ('pending', 'approved', 'hidden', 'rejected') then
    raise exception 'VALIDATION_FAILED: choose pending, approved, hidden or rejected' using errcode = '22023';
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'VALIDATION_FAILED: the reason can have at most 500 characters' using errcode = '22023';
  end if;
  if v_to in ('hidden', 'rejected') and (v_reason is null or length(v_reason) < 5) then
    raise exception 'VALIDATION_FAILED: write a reason of at least 5 characters' using errcode = '22023';
  end if;

  select r.id, r.status, r.updated_at into v_rev from public.reviews r where r.id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: review not found' using errcode = 'P0002';
  end if;
  if p_expected_version is not null
     and p_expected_version <> (extract(epoch from v_rev.updated_at) * 1000000)::bigint then
    raise exception 'CONFLICT_VERSION: this review was changed by someone else, please reload' using errcode = '40001';
  end if;

  if v_rev.status = v_to then
    return jsonb_build_object('id', p_id, 'from_status', v_rev.status, 'status', v_to, 'changed', false,
                              'version', (extract(epoch from v_rev.updated_at) * 1000000)::bigint);
  end if;

  if not (   (v_rev.status = 'pending'  and v_to in ('approved', 'hidden', 'rejected'))
          or (v_rev.status = 'approved' and v_to in ('hidden', 'rejected', 'pending'))
          or (v_rev.status = 'hidden'   and v_to in ('approved', 'rejected', 'pending'))
          or (v_rev.status = 'rejected' and v_to in ('approved', 'pending'))) then
    raise exception 'VALIDATION_FAILED: a % review cannot be moved to %', v_rev.status, v_to using errcode = '22023';
  end if;

  update public.reviews r
     set status = v_to,
         moderated_by = auth.uid(),
         moderated_at = now(),
         moderation_note = case when v_reason is not null then v_reason else r.moderation_note end
   where r.id = p_id
  returning r.updated_at into v_new;

  perform private.review_audit('review_moderated', p_id,
    jsonb_build_object('before', jsonb_build_object('status', v_rev.status),
                       'after',  jsonb_build_object('status', v_to),
                       'reason', v_reason));

  return jsonb_build_object('id', p_id, 'from_status', v_rev.status, 'status', v_to, 'changed', true,
                            'version', (extract(epoch from v_new) * 1000000)::bigint);
end;
$$;

-- ---------------------------------------------------------------------------
create or replace function public.admin_review_add_note(
  p_id               uuid,
  p_note             text,
  p_expected_version bigint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_rev  record;
  v_new  timestamptz;
begin
  if not public.has_permission('reviews.moderate') then
    raise exception 'FORBIDDEN: you cannot moderate reviews' using errcode = '42501';
  end if;
  if v_note is null or length(v_note) > 1000 then
    raise exception 'VALIDATION_FAILED: write a note of 1 to 1000 characters' using errcode = '22023';
  end if;

  select r.id, r.updated_at into v_rev from public.reviews r where r.id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: review not found' using errcode = 'P0002';
  end if;
  if p_expected_version is not null
     and p_expected_version <> (extract(epoch from v_rev.updated_at) * 1000000)::bigint then
    raise exception 'CONFLICT_VERSION: this review was changed by someone else, please reload' using errcode = '40001';
  end if;

  update public.reviews r set moderation_note = v_note where r.id = p_id returning r.updated_at into v_new;

  perform private.review_audit('review_note_added', p_id, jsonb_build_object('after', jsonb_build_object('note_changed', true)));

  return jsonb_build_object('id', p_id, 'version', (extract(epoch from v_new) * 1000000)::bigint);
end;
$$;

revoke all on function public.admin_reviews_list(jsonb) from public, anon;
revoke all on function public.admin_review_get(uuid) from public, anon;
revoke all on function public.admin_review_moderate(uuid, text, text, bigint) from public, anon;
revoke all on function public.admin_review_add_note(uuid, text, bigint) from public, anon;
grant execute on function public.admin_reviews_list(jsonb) to authenticated;
grant execute on function public.admin_review_get(uuid) to authenticated;
grant execute on function public.admin_review_moderate(uuid, text, text, bigint) to authenticated;
grant execute on function public.admin_review_add_note(uuid, text, bigint) to authenticated;

-- END OF FILE
