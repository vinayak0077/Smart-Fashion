-- Smart Fashion | Phase 6 | 016 (review part) submit_review_tx (D16, PART 5.10.11)
-- One function for "new review" and "edit my review". SERVER ONLY (EXECUTE for service_role); the submit-review Edge Function knows the user.
--   * Same idempotency key again          -> the same review, replay = true, nothing changes.
--   * The customer already reviewed it    -> EDIT: rating/title/text change, status goes back to 'pending', edited_at is set.
--                                            Only pending or approved reviews can be edited; hidden or rejected ones cannot (FORBIDDEN).
--   * No review yet                       -> must be a VERIFIED purchase: check_review_eligibility (a delivered order item of this customer).
-- The rating cache on products is updated by the existing trigger on reviews.
-- Returns { review_id, status, edited, replay }.
-- Errors: VALIDATION_FAILED, NOT_FOUND, FORBIDDEN, CONFLICT_VERSION.

create or replace function public.submit_review_tx(
  p_user_id         uuid,
  p_product_id      uuid,
  p_rating          integer,
  p_title           text,
  p_body            text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_title    text := nullif(btrim(p_title), '');
  v_body     text := nullif(btrim(p_body), '');
  v_existing record;
  v_elig     jsonb;
  v_id       uuid;
begin
  if p_user_id is null or p_product_id is null or p_idempotency_key is null then
    raise exception 'VALIDATION_FAILED: product, user and request key are required' using errcode = '22023';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'VALIDATION_FAILED: the rating must be from 1 to 5' using errcode = '22023';
  end if;
  if v_body is null or length(v_body) < 10 or length(v_body) > 2000 then
    raise exception 'VALIDATION_FAILED: the review text must be 10 to 2000 characters' using errcode = '22023';
  end if;
  if v_title is not null and length(v_title) > 100 then
    raise exception 'VALIDATION_FAILED: the title is too long' using errcode = '22023';
  end if;
  if not exists (select 1 from public.products p where p.id = p_product_id) then
    raise exception 'NOT_FOUND: product not found' using errcode = 'P0002';
  end if;

  -- Same request again: give back the same answer.
  select r.id, r.user_id, r.status into v_existing from public.reviews r where r.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.user_id <> p_user_id then
      raise exception 'VALIDATION_FAILED: this request key is already used' using errcode = '22023';
    end if;
    return jsonb_build_object('review_id', v_existing.id, 'status', v_existing.status, 'edited', false, 'replay', true);
  end if;

  -- Edit my existing review.
  select r.id, r.status into v_existing
  from public.reviews r where r.product_id = p_product_id and r.user_id = p_user_id for update;
  if found then
    if v_existing.status not in ('pending', 'approved') then
      raise exception 'FORBIDDEN: this review can no longer be edited' using errcode = '42501';
    end if;
    update public.reviews r
       set rating = p_rating, title = v_title, body = v_body, status = 'pending', edited_at = now()
     where r.id = v_existing.id;
    return jsonb_build_object('review_id', v_existing.id, 'status', 'pending', 'edited', true, 'replay', false);
  end if;

  -- New review: verified purchase only.
  v_elig := public.check_review_eligibility(p_product_id, p_user_id);
  if not coalesce((v_elig ->> 'eligible')::boolean, false) then
    raise exception 'FORBIDDEN: %', case v_elig ->> 'reason'
      when 'not_delivered' then 'you can review a product after it has been delivered'
      else 'you can review a product after you have bought it' end
      using errcode = '42501';
  end if;

  begin
    insert into public.reviews (product_id, user_id, order_item_id, rating, title, body, status, idempotency_key)
    values (p_product_id, p_user_id, (v_elig ->> 'order_item_id')::uuid, p_rating, v_title, v_body, 'pending', p_idempotency_key)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'CONFLICT_VERSION: your review was just saved, please reload' using errcode = '40001';
  end;

  return jsonb_build_object('review_id', v_id, 'status', 'pending', 'edited', false, 'replay', false);
end;
$$;

revoke all on function public.submit_review_tx(uuid, uuid, integer, text, text, uuid) from public, anon, authenticated;
grant execute on function public.submit_review_tx(uuid, uuid, integer, text, text, uuid) to service_role;

-- END OF FILE
