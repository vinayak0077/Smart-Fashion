-- @path: supabase/migrations/20261111001500_admin_settings_rpcs.sql
-- Smart Fashion | Phase 8-N | admin Settings (PART 7 section 16)
-- Permission: settings.manage (has_permission also checks the verified second factor).
-- Only the keys in private.admin_setting_rule() can be read or saved here: an ALLOW-LIST. Anything else is refused,
-- so a secret (API key, webhook secret) can never be stored through this page. Private values returned here are
-- non-secret technical values (hours, minutes, a switch). The Cash on Delivery charge is NOT in this list: it is saved
-- by admin_cod_charge_save (Shipping page), so there is one place only.
-- Saves are all-or-nothing (one call = one transaction) and use the settings `version` column (D35): a changed row
-- that someone else saved first is refused with CONFLICT_VERSION. An empty value (JSON null) removes the setting.
-- ASSUMED, check with t20: the audit triggers from 20261031002200 already write audit_log rows for settings_public and
-- settings_private (private: key and version only, never the value), and the version column rises on every UPDATE.
-- Errors start with a code (VALIDATION_FAILED, FORBIDDEN, CONFLICT_VERSION).

-- ---- the allow-list and its rules -----------------------------------------------------------------------------------
create or replace function private.admin_setting_rule(p_key text)
returns table (scope text, kind text, is_required boolean, min_n numeric, max_n numeric)
language sql
immutable
set search_path = ''
as $$
  select r.scope, r.kind, r.is_required, r.min_n, r.max_n
  from (values
    ('store_name',                   'public',  'text',      true,  null::numeric, 80::numeric),
    ('store_tagline',                'public',  'text',      false, null, 120),
    ('logo_url',                     'public',  'url_or_path', false, null, 300),
    ('seller_support_email',         'public',  'email',     false, null, 120),
    ('seller_support_phone',         'public',  'phone',     false, null, 20),
    ('business_hours',               'public',  'text',      false, null, 120),
    ('social_links',                 'public',  'links',     false, null, 2000),
    ('seller_legal_name',            'public',  'text',      false, null, 120),
    ('seller_address',               'public',  'multiline', false, null, 300),
    ('seller_gstin',                 'public',  'gstin',     false, null, 15),
    ('seller_state',                 'public',  'state',     false, null, 60),
    ('seller_grievance_contact',     'public',  'text',      false, null, 200),
    ('cod_needs_staff_confirmation', 'private', 'bool',      false, null, null),
    ('cod_confirmation_hours',       'private', 'int',       false, 1, 720),
    ('return_window_days',           'public',  'int',       false, 0, 365),
    ('stock_reservation_minutes',    'private', 'int',       false, 1, 1440),
    ('new_arrivals_days',            'public',  'int',       false, 1, 365),
    ('product_shipping_info_md',     'public',  'multiline', false, null, 5000),
    ('product_returns_info_md',      'public',  'multiline', false, null, 5000),
    ('seo_default_title',            'public',  'text',      false, null, 70),
    ('seo_default_description',      'public',  'text',      false, null, 160),
    ('seo_share_image_url',          'public',  'url_or_path', false, null, 300)
  ) as r(key, scope, kind, is_required, min_n, max_n)
  where r.key = p_key
$$;

-- Checks one value against its rule. Returns the cleaned value (JSON null = "not set"). Raises VALIDATION_FAILED.
create or replace function private.admin_setting_clean(p_key text, p_value jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_rule  record;
  v_text  text;
  v_n     numeric;
  v_item  jsonb;
  v_out   jsonb := '[]'::jsonb;
  v_label text;
  v_url   text;
  v_state text;
  v_digits integer;
begin
  select * into v_rule from private.admin_setting_rule(p_key);
  if not found then
    raise exception 'VALIDATION_FAILED: "%" is not a setting that can be changed here.', left(coalesce(p_key, ''), 60) using errcode = '22023';
  end if;

  if p_value is null or jsonb_typeof(p_value) = 'null' then
    if v_rule.is_required then
      raise exception 'VALIDATION_FAILED: % is required.', p_key using errcode = '22023';
    end if;
    return 'null'::jsonb;
  end if;

  if v_rule.kind = 'bool' then
    if jsonb_typeof(p_value) <> 'boolean' then
      raise exception 'VALIDATION_FAILED: % must be on or off.', p_key using errcode = '22023';
    end if;
    return p_value;
  end if;

  if v_rule.kind = 'int' then
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}') !~ '^[0-9]+$' then
      raise exception 'VALIDATION_FAILED: % must be a whole number.', p_key using errcode = '22023';
    end if;
    v_n := (p_value #>> '{}')::numeric;
    if v_n < v_rule.min_n or v_n > v_rule.max_n then
      raise exception 'VALIDATION_FAILED: % must be from % to %.', p_key, v_rule.min_n, v_rule.max_n using errcode = '22023';
    end if;
    return p_value;
  end if;

  if v_rule.kind = 'links' then
    if jsonb_typeof(p_value) <> 'array' or jsonb_array_length(p_value) > 8 then
      raise exception 'VALIDATION_FAILED: Social links must be a list of at most 8 links.' using errcode = '22023';
    end if;
    for v_item in select * from jsonb_array_elements(p_value) loop
      if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'label') <> 'string' or jsonb_typeof(v_item -> 'url') <> 'string' then
        raise exception 'VALIDATION_FAILED: Each social link needs a label and an address.' using errcode = '22023';
      end if;
      v_label := btrim(v_item ->> 'label');
      v_url := btrim(v_item ->> 'url');
      if length(v_label) < 1 or length(v_label) > 40 then
        raise exception 'VALIDATION_FAILED: Each social link label must be 1 to 40 characters.' using errcode = '22023';
      end if;
      if v_url !~* '^https://[^[:space:]]+\.[^[:space:]]+$' or length(v_url) > 300 then
        raise exception 'VALIDATION_FAILED: Social link addresses must start with https://' using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', v_label, 'url', v_url));
    end loop;
    if jsonb_array_length(v_out) = 0 then return 'null'::jsonb; end if;
    return v_out;
  end if;

  -- everything else is text
  if jsonb_typeof(p_value) <> 'string' then
    raise exception 'VALIDATION_FAILED: % must be text.', p_key using errcode = '22023';
  end if;
  v_text := btrim(p_value #>> '{}');
  if v_text = '' then
    if v_rule.is_required then
      raise exception 'VALIDATION_FAILED: % is required.', p_key using errcode = '22023';
    end if;
    return 'null'::jsonb;
  end if;
  if length(v_text) > v_rule.max_n then
    raise exception 'VALIDATION_FAILED: % must be at most % characters.', p_key, v_rule.max_n::integer using errcode = '22023';
  end if;

  case v_rule.kind
    when 'text' then
      if v_text ~ '[\r\n]' then
        raise exception 'VALIDATION_FAILED: % must be on one line.', p_key using errcode = '22023';
      end if;
    when 'multiline' then
      null;
    when 'email' then
      if v_text !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
        raise exception 'VALIDATION_FAILED: Enter a valid email address.' using errcode = '22023';
      end if;
    when 'phone' then
      v_digits := length(regexp_replace(v_text, '[^0-9]', '', 'g'));
      if v_text !~ '^\+?[0-9 ()-]+$' or v_digits < 7 or v_digits > 15 then
        raise exception 'VALIDATION_FAILED: Enter a valid phone number (7 to 15 digits).' using errcode = '22023';
      end if;
    when 'gstin' then
      v_text := upper(regexp_replace(v_text, '[[:space:]]', '', 'g'));
      if v_text !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
        raise exception 'VALIDATION_FAILED: GSTIN must be 15 characters, like 22AAAAA0000A1Z5.' using errcode = '22023';
      end if;
    when 'url_or_path' then
      if v_text !~* '^(https://[^[:space:]]+\.[^[:space:]]+|/[^[:space:]/][^[:space:]]*)$' then
        raise exception 'VALIDATION_FAILED: Use a https:// address or a path starting with /.' using errcode = '22023';
      end if;
    when 'state' then
      select s into v_state from unnest(private.indian_states()) as s where lower(s) = lower(v_text);
      if v_state is null then
        raise exception 'VALIDATION_FAILED: Use the full official state name, for example Punjab or Tamil Nadu.' using errcode = '22023';
      end if;
      v_text := v_state;
    else
      raise exception 'VALIDATION_FAILED: Unsupported setting type.' using errcode = '22023';
  end case;
  return to_jsonb(v_text);
end;
$$;

revoke all on function private.admin_setting_rule(text) from public, anon, authenticated;
revoke all on function private.admin_setting_clean(text, jsonb) from public, anon, authenticated;

-- ---- read: every allow-listed setting that exists --------------------------------------------------------------------
create or replace function public.admin_settings_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage settings.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(x.item order by x.k), '[]'::jsonb) into v_items
  from (
    select s.key as k, jsonb_build_object('key', s.key, 'scope', 'public', 'value', s.value, 'version', s.version) as item
    from public.settings_public s
    where exists (select 1 from private.admin_setting_rule(s.key) r where r.scope = 'public')
    union all
    select s.key, jsonb_build_object('key', s.key, 'scope', 'private', 'value', s.value, 'version', s.version)
    from public.settings_private s
    where exists (select 1 from private.admin_setting_rule(s.key) r where r.scope = 'private')
  ) x;
  return jsonb_build_object('items', v_items);
end;
$$;

-- ---- save: a list of changes, all or nothing --------------------------------------------------------------------------
-- p_changes: [ { "key": "...", "value": <json or null>, "expected_version": <int or null> }, ... ]
-- Returns { "saved": [ { key, scope, version, deleted, changed } ] }
create or replace function public.admin_settings_save(p_changes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item    jsonb;
  v_key     text;
  v_rule    record;
  v_val     jsonb;
  v_exp     integer;
  v_cur     record;
  v_ver     integer;
  v_seen    text[] := '{}';
  v_saved   jsonb := '[]'::jsonb;
begin
  if not public.has_permission('settings.manage') then
    raise exception 'FORBIDDEN: You are not allowed to manage settings.' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) = 0 then
    raise exception 'VALIDATION_FAILED: There is nothing to save.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_changes) > 30 then
    raise exception 'VALIDATION_FAILED: Save at most 30 settings at a time.' using errcode = '22023';
  end if;
  perform set_config('app.actor_id', coalesce(auth.uid()::text, ''), true);

  for v_item in select * from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'key') <> 'string' then
      raise exception 'VALIDATION_FAILED: Each change needs a key.' using errcode = '22023';
    end if;
    v_key := v_item ->> 'key';
    if v_key = any (v_seen) then
      raise exception 'VALIDATION_FAILED: "%" appears twice.', left(v_key, 60) using errcode = '22023';
    end if;
    v_seen := v_seen || v_key;
    v_val := private.admin_setting_clean(v_key, v_item -> 'value');
    select * into v_rule from private.admin_setting_rule(v_key);

    if v_item -> 'expected_version' is null or jsonb_typeof(v_item -> 'expected_version') = 'null' then
      v_exp := null;
    elsif jsonb_typeof(v_item -> 'expected_version') = 'number' and (v_item ->> 'expected_version') ~ '^[0-9]+$' then
      v_exp := (v_item ->> 'expected_version')::integer;
    else
      raise exception 'VALIDATION_FAILED: Reload the settings before saving.' using errcode = '22023';
    end if;

    if v_rule.scope = 'public' then
      select key, value, version into v_cur from public.settings_public where key = v_key for update;
    else
      select key, value, version into v_cur from public.settings_private where key = v_key for update;
    end if;

    if not found then
      if v_exp is not null then
        raise exception 'CONFLICT_VERSION: A setting was removed by someone else. Reload and try again.' using errcode = '40001';
      end if;
      if jsonb_typeof(v_val) = 'null' then
        v_saved := v_saved || jsonb_build_array(jsonb_build_object('key', v_key, 'scope', v_rule.scope, 'version', null, 'deleted', false, 'changed', false));
        continue;
      end if;
      if v_rule.scope = 'public' then
        insert into public.settings_public (key, value, description, updated_by)
        values (v_key, v_val, 'Set in admin Settings', auth.uid()) returning version into v_ver;
      else
        insert into public.settings_private (key, value, description, updated_by)
        values (v_key, v_val, 'Set in admin Settings', auth.uid()) returning version into v_ver;
      end if;
      v_saved := v_saved || jsonb_build_array(jsonb_build_object('key', v_key, 'scope', v_rule.scope, 'version', v_ver, 'deleted', false, 'changed', true));
      continue;
    end if;

    if v_exp is null or v_cur.version <> v_exp then
      raise exception 'CONFLICT_VERSION: A setting was changed by someone else. Reload and try again.' using errcode = '40001';
    end if;

    if jsonb_typeof(v_val) = 'null' then
      if v_rule.scope = 'public' then
        delete from public.settings_public where key = v_key;
      else
        delete from public.settings_private where key = v_key;
      end if;
      v_saved := v_saved || jsonb_build_array(jsonb_build_object('key', v_key, 'scope', v_rule.scope, 'version', null, 'deleted', true, 'changed', true));
    elsif v_cur.value = v_val then
      v_saved := v_saved || jsonb_build_array(jsonb_build_object('key', v_key, 'scope', v_rule.scope, 'version', v_cur.version, 'deleted', false, 'changed', false));
    else
      if v_rule.scope = 'public' then
        update public.settings_public set value = v_val, updated_by = auth.uid() where key = v_key returning version into v_ver;
      else
        update public.settings_private set value = v_val, updated_by = auth.uid() where key = v_key returning version into v_ver;
      end if;
      v_saved := v_saved || jsonb_build_array(jsonb_build_object('key', v_key, 'scope', v_rule.scope, 'version', v_ver, 'deleted', false, 'changed', true));
    end if;
  end loop;

  return jsonb_build_object('saved', v_saved);
end;
$$;

revoke all on function public.admin_settings_list() from public, anon;
revoke all on function public.admin_settings_save(jsonb) from public, anon;
grant execute on function public.admin_settings_list() to authenticated;
grant execute on function public.admin_settings_save(jsonb) to authenticated;

-- END OF FILE
