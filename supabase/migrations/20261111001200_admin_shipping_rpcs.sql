-- @path: supabase/migrations/20261111001200_admin_shipping_rpcs.sql
-- Smart Fashion | Phase 8-K | admin Shipping (PART 7 section 12)
-- Permission: shipping.manage. Every function checks it and a verified second factor (has_permission does both).
-- The real shipping price is still decided ONLY by quote_cart. These functions never calculate a price, and changing
-- a rate never touches orders already placed (orders keep their own shipping_charge_minor).
-- shipping_zones, shipping_rates and serviceable_pincodes have NO `version` column: the version used for the
-- "someone else saved first" check is the updated_at time in microseconds (private.admin_ship_version).
-- The settings row `cod_charge_minor` (settings_public) has a real version column.
-- Rules enforced here: a state is in only one ACTIVE zone; exactly one default zone is kept (never un-defaulted or
-- switched off directly: choose another default first); a zone with PIN codes is never deleted; PIN states must be the
-- official names (GST depends on them); at most 5000 PIN codes per save.
-- ASSUMED, check with t17: the touch trigger raises updated_at on every UPDATE of these tables, and the audit
-- triggers from 20261031002200 (re-attached below with more fields) write audit_log rows.
-- Errors start with a code (VALIDATION_FAILED, FORBIDDEN, NOT_FOUND, CONFLICT_VERSION).

create or replace function private.admin_ship_version(p_ts timestamptz)
returns bigint
language sql
immutable
set search_path = ''
as $$ select round(extract(epoch from p_ts) * 1000000)::bigint $$;

create or replace function private.indian_states()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
    'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
    'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep',
    'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
    'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
    'West Bengal']::text[]
$$;

revoke all on function private.admin_ship_version(timestamptz) from public, anon, authenticated;
revoke all on function private.indian_states() from public, anon, authenticated;

-- More audit fields than 20261031002200 had (same helper, safe to re-run).
select private.attach_audit('public.shipping_zones', array['name','states','is_default','is_active']);
select private.attach_audit('public.shipping_rates', array['zone_id','method','name','charge_minor','free_above_minor',
  'estimated_min_days','estimated_max_days','is_active']);

-- ---- everything on one screen: zones, rates, Cash on Delivery charge ------------------------------------------------
create or replace function public.admin_shipping_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_zones jsonb;
  v_rates jsonb;
  v_cod   jsonb;
  v_total bigint;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', z.id, 'name', z.name, 'states', to_jsonb(z.states), 'is_default', z.is_default,
           'is_active', z.is_active, 'version', private.admin_ship_version(z.updated_at),
           'pincode_count', coalesce(p.n, 0), 'pincode_cod_count', coalesce(p.cod, 0))
           order by z.is_default desc, lower(z.name)), '[]'::jsonb)
    into v_zones
  from public.shipping_zones z
  left join (select zone_id, count(*) as n, count(*) filter (where cod_available) as cod
             from public.serviceable_pincodes group by zone_id) p on p.zone_id = z.id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'zone_id', r.zone_id, 'method', r.method, 'name', r.name, 'charge_minor', r.charge_minor,
           'free_above_minor', r.free_above_minor, 'estimated_min_days', r.estimated_min_days,
           'estimated_max_days', r.estimated_max_days, 'is_active', r.is_active,
           'version', private.admin_ship_version(r.updated_at))
           order by r.zone_id, r.method), '[]'::jsonb)
    into v_rates
  from public.shipping_rates r;

  select jsonb_build_object('value', s.value, 'version', s.version) into v_cod
  from public.settings_public s where s.key = 'cod_charge_minor';

  select count(*) into v_total from public.serviceable_pincodes;

  return jsonb_build_object('zones', v_zones, 'rates', v_rates, 'cod', v_cod, 'pincode_total', v_total);
end;
$$;

-- ---- PIN code list (paged) -------------------------------------------------------------------------------------------
create or replace function public.admin_pincodes_list(p_query jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_query ->> 'search', '')), '');
  v_like   text;
  v_zone   uuid;
  v_cod    text := coalesce(p_query ->> 'cod', 'all');
  v_page   integer := greatest(coalesce(nullif(p_query ->> 'page', '')::integer, 1), 1);
  v_size   integer := least(greatest(coalesce(nullif(p_query ->> 'page_size', '')::integer, 25), 1), 100);
  v_total  bigint;
  v_rows   jsonb;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  begin
    v_zone := nullif(p_query ->> 'zone_id', '')::uuid;
  exception when invalid_text_representation then
    raise exception 'VALIDATION_FAILED: Choose a zone from the list.' using errcode = '22023';
  end;
  if v_cod not in ('all', 'cod', 'no_cod') then v_cod := 'all'; end if;
  v_like := case when v_search is null then null
                 else '%' || replace(replace(replace(lower(v_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;

  select count(*) into v_total
  from public.serviceable_pincodes p
  where (v_zone is null or p.zone_id = v_zone)
    and (v_cod = 'all' or (v_cod = 'cod' and p.cod_available) or (v_cod = 'no_cod' and not p.cod_available))
    and (v_like is null or p.pincode like v_like or lower(coalesce(p.city, '')) like v_like or lower(p.state) like v_like);

  select coalesce(jsonb_agg(to_jsonb(t) order by t.pincode), '[]'::jsonb) into v_rows
  from (
    select p.pincode, p.zone_id, z.name as zone_name, p.city, p.state, p.cod_available, p.is_active
    from public.serviceable_pincodes p
    join public.shipping_zones z on z.id = p.zone_id
    where (v_zone is null or p.zone_id = v_zone)
      and (v_cod = 'all' or (v_cod = 'cod' and p.cod_available) or (v_cod = 'no_cod' and not p.cod_available))
      and (v_like is null or p.pincode like v_like or lower(coalesce(p.city, '')) like v_like or lower(p.state) like v_like)
    order by p.pincode
    limit v_size offset (v_page - 1) * v_size
  ) t;

  return jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$$;

-- ---- zone: create or edit ---------------------------------------------------------------------------------------------
-- p_data keys: name, states (array of official state names), is_default, is_active.
create or replace function public.admin_zone_save(p_id uuid, p_expected_version bigint, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name    text;
  v_states  text[];
  v_default boolean;
  v_active  boolean;
  v_old     record;
  v_id      uuid;
  v_updated timestamptz;
  v_bad     text;
  v_clash   text;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'VALIDATION_FAILED: Missing zone details.' using errcode = '22023';
  end if;

  v_name := regexp_replace(btrim(coalesce(p_data ->> 'name', '')), '\s+', ' ', 'g');
  if length(v_name) < 2 or length(v_name) > 80 then
    raise exception 'VALIDATION_FAILED: The zone name must be 2 to 80 characters.' using errcode = '22023';
  end if;
  begin
    v_default := coalesce((p_data ->> 'is_default')::boolean, false);
    v_active  := coalesce((p_data ->> 'is_active')::boolean, true);
  exception when invalid_text_representation then
    raise exception 'VALIDATION_FAILED: Choose yes or no for the switches.' using errcode = '22023';
  end;
  if p_data -> 'states' is not null and jsonb_typeof(p_data -> 'states') <> 'array' then
    raise exception 'VALIDATION_FAILED: States must be a list.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct s), '{}'::text[]) into v_states
  from jsonb_array_elements_text(coalesce(p_data -> 'states', '[]'::jsonb)) as s;
  if cardinality(v_states) > 40 then
    raise exception 'VALIDATION_FAILED: Too many states in one zone.' using errcode = '22023';
  end if;
  select s into v_bad from unnest(v_states) as s where not (s = any (private.indian_states())) limit 1;
  if v_bad is not null then
    raise exception 'VALIDATION_FAILED: "%" is not an official state name.', v_bad using errcode = '22023';
  end if;
  if cardinality(v_states) = 0 and not v_default then
    raise exception 'VALIDATION_FAILED: Choose at least one state.' using errcode = '22023';
  end if;
  if v_default and not v_active then
    raise exception 'VALIDATION_FAILED: The default zone must stay switched on.' using errcode = '22023';
  end if;

  if v_active then
    select z.name || ' (' || x.s || ')' into v_clash
    from public.shipping_zones z cross join lateral unnest(z.states) as x(s)
    where z.is_active and z.id is distinct from p_id and x.s = any (v_states)
    limit 1;
    if v_clash is not null then
      raise exception 'VALIDATION_FAILED: A state can be in only one active zone. Already used by: %.', v_clash using errcode = '22023';
    end if;
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);

  begin
    if p_id is null then
      if v_default then update public.shipping_zones set is_default = false where is_default; end if;
      insert into public.shipping_zones (name, states, is_default, is_active)
      values (v_name, v_states, v_default, v_active)
      returning id, updated_at into v_id, v_updated;
      return jsonb_build_object('id', v_id, 'version', private.admin_ship_version(v_updated), 'created', true);
    end if;

    select id, is_default, updated_at into v_old from public.shipping_zones where id = p_id for update;
    if not found then
      raise exception 'NOT_FOUND: That zone does not exist.' using errcode = 'P0002';
    end if;
    if p_expected_version is null or private.admin_ship_version(v_old.updated_at) <> p_expected_version then
      raise exception 'CONFLICT_VERSION: This zone was changed by someone else. Reload and try again.' using errcode = '40001';
    end if;
    if v_old.is_default and not v_default then
      raise exception 'VALIDATION_FAILED: Make another zone the default first; there must always be one.' using errcode = '22023';
    end if;
    if v_default and not v_old.is_default then
      update public.shipping_zones set is_default = false where is_default and id <> p_id;
    end if;
    update public.shipping_zones
       set name = v_name, states = v_states, is_default = v_default, is_active = v_active
     where id = p_id
    returning updated_at into v_updated;
    return jsonb_build_object('id', p_id, 'version', private.admin_ship_version(v_updated), 'created', false);
  exception when unique_violation then
    raise exception 'VALIDATION_FAILED: Another zone already has that name.' using errcode = '22023';
  end;
end;
$$;

create or replace function public.admin_zone_set_active(p_id uuid, p_active boolean, p_expected_version bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old     record;
  v_updated timestamptz;
  v_clash   text;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'VALIDATION_FAILED: Choose on or off.' using errcode = '22023';
  end if;
  select id, states, is_default, is_active, updated_at into v_old from public.shipping_zones where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: That zone does not exist.' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and private.admin_ship_version(v_old.updated_at) <> p_expected_version then
    raise exception 'CONFLICT_VERSION: This zone was changed by someone else. Reload and try again.' using errcode = '40001';
  end if;
  if v_old.is_active = p_active then
    return jsonb_build_object('id', p_id, 'is_active', p_active, 'version', private.admin_ship_version(v_old.updated_at), 'changed', false);
  end if;
  if not p_active and v_old.is_default then
    raise exception 'VALIDATION_FAILED: The default zone cannot be switched off. Make another zone the default first.' using errcode = '22023';
  end if;
  if p_active then
    select z.name || ' (' || x.s || ')' into v_clash
    from public.shipping_zones z cross join lateral unnest(z.states) as x(s)
    where z.is_active and z.id <> p_id and x.s = any (v_old.states)
    limit 1;
    if v_clash is not null then
      raise exception 'VALIDATION_FAILED: A state can be in only one active zone. Already used by: %.', v_clash using errcode = '22023';
    end if;
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  update public.shipping_zones set is_active = p_active where id = p_id returning updated_at into v_updated;
  return jsonb_build_object('id', p_id, 'is_active', p_active, 'version', private.admin_ship_version(v_updated), 'changed', true);
end;
$$;

-- A zone with PIN codes, or the default zone, is never deleted. Its rates go with it (they cascade).
create or replace function public.admin_zone_delete(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old record;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  select id, is_default into v_old from public.shipping_zones where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: That zone does not exist.' using errcode = 'P0002';
  end if;
  if v_old.is_default then
    raise exception 'VALIDATION_FAILED: The default zone cannot be deleted. Make another zone the default first.' using errcode = '22023';
  end if;
  if exists (select 1 from public.serviceable_pincodes where zone_id = p_id) then
    raise exception 'VALIDATION_FAILED: This zone still has PIN codes. Move or remove them first, or switch the zone off.' using errcode = '22023';
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  delete from public.shipping_zones where id = p_id;
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- ---- rate: create or edit ---------------------------------------------------------------------------------------------
-- p_data keys: zone_id, method ('standard'|'express'), name, charge_minor, free_above_minor, estimated_min_days,
-- estimated_max_days, is_active. The zone and the method of an existing rate cannot change.
create or replace function public.admin_rate_save(p_id uuid, p_expected_version bigint, p_data jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_zone    uuid;
  v_method  text;
  v_name    text;
  v_charge  bigint;
  v_free    bigint;
  v_min     integer;
  v_max     integer;
  v_active  boolean;
  v_old     record;
  v_id      uuid;
  v_updated timestamptz;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'VALIDATION_FAILED: Missing rate details.' using errcode = '22023';
  end if;
  begin
    v_zone   := nullif(p_data ->> 'zone_id', '')::uuid;
    v_method := p_data ->> 'method';
    v_name   := regexp_replace(btrim(coalesce(p_data ->> 'name', '')), '\s+', ' ', 'g');
    v_charge := (p_data ->> 'charge_minor')::bigint;
    v_free   := nullif(p_data ->> 'free_above_minor', '')::bigint;
    v_min    := (p_data ->> 'estimated_min_days')::integer;
    v_max    := (p_data ->> 'estimated_max_days')::integer;
    v_active := coalesce((p_data ->> 'is_active')::boolean, true);
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'VALIDATION_FAILED: Some rate values are not valid numbers.' using errcode = '22023';
  end;
  if v_method is null or v_method not in ('standard', 'express') then
    raise exception 'VALIDATION_FAILED: Choose standard or express delivery.' using errcode = '22023';
  end if;
  if length(v_name) < 1 or length(v_name) > 60 then
    raise exception 'VALIDATION_FAILED: The label must be 1 to 60 characters.' using errcode = '22023';
  end if;
  if v_charge is null or v_charge < 0 or v_charge > 1000000 then
    raise exception 'VALIDATION_FAILED: The charge must be from Rs 0 to Rs 10,000.' using errcode = '22023';
  end if;
  if v_free is not null and (v_free <= 0 or v_free > 100000000) then
    raise exception 'VALIDATION_FAILED: The free-delivery level must be above Rs 0 (or left empty).' using errcode = '22023';
  end if;
  if v_min is null or v_max is null or v_min < 0 or v_max > 60 or v_max < v_min then
    raise exception 'VALIDATION_FAILED: Delivery days must be whole days from 0 to 60, earliest not after latest.' using errcode = '22023';
  end if;

  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);

  begin
    if p_id is null then
      if v_zone is null or not exists (select 1 from public.shipping_zones where id = v_zone) then
        raise exception 'VALIDATION_FAILED: Choose an existing zone.' using errcode = '22023';
      end if;
      insert into public.shipping_rates (zone_id, method, name, charge_minor, free_above_minor,
                                         estimated_min_days, estimated_max_days, is_active)
      values (v_zone, v_method, v_name, v_charge, v_free, v_min, v_max, v_active)
      returning id, updated_at into v_id, v_updated;
      return jsonb_build_object('id', v_id, 'version', private.admin_ship_version(v_updated), 'created', true);
    end if;

    select id, zone_id, method, updated_at into v_old from public.shipping_rates where id = p_id for update;
    if not found then
      raise exception 'NOT_FOUND: That rate does not exist.' using errcode = 'P0002';
    end if;
    if p_expected_version is null or private.admin_ship_version(v_old.updated_at) <> p_expected_version then
      raise exception 'CONFLICT_VERSION: This rate was changed by someone else. Reload and try again.' using errcode = '40001';
    end if;
    if v_old.zone_id is distinct from v_zone or v_old.method <> v_method then
      raise exception 'VALIDATION_FAILED: The zone and the method of a rate cannot change. Add a new rate instead.' using errcode = '22023';
    end if;
    update public.shipping_rates
       set name = v_name, charge_minor = v_charge, free_above_minor = v_free,
           estimated_min_days = v_min, estimated_max_days = v_max, is_active = v_active
     where id = p_id
    returning updated_at into v_updated;
    return jsonb_build_object('id', p_id, 'version', private.admin_ship_version(v_updated), 'created', false);
  exception when unique_violation then
    raise exception 'VALIDATION_FAILED: That zone already has a % rate. Edit it instead.', v_method using errcode = '22023';
  end;
end;
$$;

create or replace function public.admin_rate_set_active(p_id uuid, p_active boolean, p_expected_version bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old     record;
  v_updated timestamptz;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'VALIDATION_FAILED: Choose on or off.' using errcode = '22023';
  end if;
  select id, is_active, updated_at into v_old from public.shipping_rates where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND: That rate does not exist.' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and private.admin_ship_version(v_old.updated_at) <> p_expected_version then
    raise exception 'CONFLICT_VERSION: This rate was changed by someone else. Reload and try again.' using errcode = '40001';
  end if;
  if v_old.is_active = p_active then
    return jsonb_build_object('id', p_id, 'is_active', p_active, 'version', private.admin_ship_version(v_old.updated_at), 'changed', false);
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  update public.shipping_rates set is_active = p_active where id = p_id returning updated_at into v_updated;
  return jsonb_build_object('id', p_id, 'is_active', p_active, 'version', private.admin_ship_version(v_updated), 'changed', true);
end;
$$;

-- Deleting a rate only changes future quotes; orders keep the shipping charge they were placed with.
create or replace function public.admin_rate_delete(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.shipping_rates where id = p_id) then
    raise exception 'NOT_FOUND: That rate does not exist.' using errcode = 'P0002';
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);
  delete from public.shipping_rates where id = p_id;
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

-- ---- PIN codes: add or update many at once -----------------------------------------------------------------------------
-- p_rows: array of { pincode, city, state, cod_available }. Rows without a state use p_default_state.
-- A PIN that already exists is MOVED to p_zone_id and updated (and switched on). One audit row covers the whole save.
create or replace function public.admin_pincodes_save(p_zone_id uuid, p_rows jsonb, p_default_state text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_default text := nullif(btrim(coalesce(p_default_state, '')), '');
  v_bad     text;
  v_cnt     bigint;
  v_norm    jsonb;
  v_added   integer;
  v_updated integer;
  v_role    text;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'VALIDATION_FAILED: There are no PIN codes to save.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 5000 then
    raise exception 'VALIDATION_FAILED: At most 5000 PIN codes can be saved at once.' using errcode = '22023';
  end if;
  if v_default is not null and not (v_default = any (private.indian_states())) then
    raise exception 'VALIDATION_FAILED: "%" is not an official state name.', v_default using errcode = '22023';
  end if;
  if not exists (select 1 from public.shipping_zones where id = p_zone_id and is_active) then
    raise exception 'VALIDATION_FAILED: Choose an active zone for these PIN codes.' using errcode = '22023';
  end if;

  begin
    select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb) into v_norm
    from (
      select distinct on (btrim(x.pincode))
             btrim(x.pincode) as pincode,
             nullif(left(regexp_replace(btrim(coalesce(x.city, '')), '\s+', ' ', 'g'), 60), '') as city,
             coalesce(nullif(btrim(coalesce(x.state, '')), ''), v_default) as state,
             coalesce(x.cod_available, true) as cod_available
      from jsonb_to_recordset(p_rows) as x(pincode text, city text, state text, cod_available boolean)
      order by btrim(x.pincode)
    ) n;
  exception when invalid_text_representation or datatype_mismatch or invalid_parameter_value then
    raise exception 'VALIDATION_FAILED: The PIN code list is not in the expected form.' using errcode = '22023';
  end;

  select coalesce(min(coalesce(s.pincode, '(empty)')), null), count(*) into v_bad, v_cnt
  from jsonb_to_recordset(v_norm) as s(pincode text, city text, state text, cod_available boolean)
  where s.pincode is null or s.pincode !~ '^[1-9][0-9]{5}$';
  if v_cnt > 0 then
    raise exception 'VALIDATION_FAILED: "%" is not a valid PIN code (6 digits, not starting with 0).', v_bad using errcode = '22023';
  end if;
  select min(s.pincode), count(*) into v_bad, v_cnt
  from jsonb_to_recordset(v_norm) as s(pincode text, city text, state text, cod_available boolean)
  where s.state is null;
  if v_cnt > 0 then
    raise exception 'VALIDATION_FAILED: PIN % has no state. Choose a state for PIN codes without one.', v_bad using errcode = '22023';
  end if;
  select min(s.pincode), count(*) into v_bad, v_cnt
  from jsonb_to_recordset(v_norm) as s(pincode text, city text, state text, cod_available boolean)
  where not (s.state = any (private.indian_states()));
  if v_cnt > 0 then
    raise exception 'VALIDATION_FAILED: Unknown state for PIN %. Use the full official state name.', v_bad using errcode = '22023';
  end if;

  with ins as (
    insert into public.serviceable_pincodes (pincode, zone_id, city, state, cod_available, is_active)
    select s.pincode, p_zone_id, s.city, s.state, s.cod_available, true
    from jsonb_to_recordset(v_norm) as s(pincode text, city text, state text, cod_available boolean)
    on conflict (pincode) do update
      set zone_id = excluded.zone_id,
          city = coalesce(excluded.city, public.serviceable_pincodes.city),
          state = excluded.state,
          cod_available = excluded.cod_available,
          is_active = true
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_added, v_updated from ins;

  select r.key into v_role from public.staff_members sm join public.roles r on r.id = sm.role_id where sm.user_id = auth.uid();
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary)
  values (auth.uid(), v_role, 'bulk_upsert', 'serviceable_pincodes', p_zone_id::text,
          jsonb_build_object('before', '{}'::jsonb, 'after', jsonb_build_object('added', v_added, 'updated', v_updated)));

  return jsonb_build_object('added', v_added, 'updated', v_updated);
end;
$$;

-- ---- PIN codes: change many at once (remove, switch Cash on Delivery or the PIN itself on/off) ------------------------
create or replace function public.admin_pincodes_set(p_pincodes text[], p_action text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_n    integer;
  v_role text;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('remove', 'cod_on', 'cod_off', 'on', 'off') then
    raise exception 'VALIDATION_FAILED: Choose what to do with the PIN codes.' using errcode = '22023';
  end if;
  if p_pincodes is null or cardinality(p_pincodes) = 0 or cardinality(p_pincodes) > 1000 then
    raise exception 'VALIDATION_FAILED: Choose 1 to 1000 PIN codes.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_pincodes) as p where p is null or p !~ '^[1-9][0-9]{5}$') then
    raise exception 'VALIDATION_FAILED: One of the PIN codes is not valid.' using errcode = '22023';
  end if;

  if p_action = 'remove' then
    delete from public.serviceable_pincodes where pincode = any (p_pincodes);
  elsif p_action = 'cod_on' then
    update public.serviceable_pincodes set cod_available = true where pincode = any (p_pincodes);
  elsif p_action = 'cod_off' then
    update public.serviceable_pincodes set cod_available = false where pincode = any (p_pincodes);
  elsif p_action = 'on' then
    update public.serviceable_pincodes set is_active = true where pincode = any (p_pincodes);
  else
    update public.serviceable_pincodes set is_active = false where pincode = any (p_pincodes);
  end if;
  get diagnostics v_n = row_count;

  select r.key into v_role from public.staff_members sm join public.roles r on r.id = sm.role_id where sm.user_id = auth.uid();
  insert into public.audit_log (actor_id, actor_role, action, entity_type, entity_id, summary)
  values (auth.uid(), v_role, 'bulk_' || p_action, 'serviceable_pincodes', null,
          jsonb_build_object('before', '{}'::jsonb, 'after', jsonb_build_object('count', v_n)));

  return jsonb_build_object('action', p_action, 'changed', v_n);
end;
$$;

-- ---- Cash on Delivery charge (settings_public.cod_charge_minor) -------------------------------------------------------
create or replace function public.admin_cod_charge_save(p_minor bigint, p_expected_version integer default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old     record;
  v_version integer;
begin
  if not public.has_permission('shipping.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage shipping.' using errcode = '42501';
  end if;
  if p_minor is null or p_minor < 0 or p_minor > 1000000 then
    raise exception 'VALIDATION_FAILED: The Cash on Delivery charge must be from Rs 0 to Rs 10,000.' using errcode = '22023';
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);

  select key, version into v_old from public.settings_public where key = 'cod_charge_minor' for update;
  if not found then
    insert into public.settings_public (key, value, description, updated_by)
    values ('cod_charge_minor', to_jsonb(p_minor), 'Extra charge for Cash on Delivery, in paise', auth.uid())
    returning version into v_version;
    return jsonb_build_object('value', p_minor, 'version', v_version, 'created', true);
  end if;
  if p_expected_version is null or v_old.version <> p_expected_version then
    raise exception 'CONFLICT_VERSION: This setting was changed by someone else. Reload and try again.' using errcode = '40001';
  end if;
  update public.settings_public set value = to_jsonb(p_minor), updated_by = auth.uid()
   where key = 'cod_charge_minor' returning version into v_version;
  return jsonb_build_object('value', p_minor, 'version', v_version, 'created', false);
end;
$$;

revoke all on function public.admin_shipping_overview() from public, anon;
revoke all on function public.admin_pincodes_list(jsonb) from public, anon;
revoke all on function public.admin_zone_save(uuid, bigint, jsonb) from public, anon;
revoke all on function public.admin_zone_set_active(uuid, boolean, bigint) from public, anon;
revoke all on function public.admin_zone_delete(uuid) from public, anon;
revoke all on function public.admin_rate_save(uuid, bigint, jsonb) from public, anon;
revoke all on function public.admin_rate_set_active(uuid, boolean, bigint) from public, anon;
revoke all on function public.admin_rate_delete(uuid) from public, anon;
revoke all on function public.admin_pincodes_save(uuid, jsonb, text) from public, anon;
revoke all on function public.admin_pincodes_set(text[], text) from public, anon;
revoke all on function public.admin_cod_charge_save(bigint, integer) from public, anon;
grant execute on function public.admin_shipping_overview() to authenticated;
grant execute on function public.admin_pincodes_list(jsonb) to authenticated;
grant execute on function public.admin_zone_save(uuid, bigint, jsonb) to authenticated;
grant execute on function public.admin_zone_set_active(uuid, boolean, bigint) to authenticated;
grant execute on function public.admin_zone_delete(uuid) to authenticated;
grant execute on function public.admin_rate_save(uuid, bigint, jsonb) to authenticated;
grant execute on function public.admin_rate_set_active(uuid, boolean, bigint) to authenticated;
grant execute on function public.admin_rate_delete(uuid) to authenticated;
grant execute on function public.admin_pincodes_save(uuid, jsonb, text) to authenticated;
grant execute on function public.admin_pincodes_set(text[], text) to authenticated;
grant execute on function public.admin_cod_charge_save(bigint, integer) to authenticated;

-- END OF FILE
