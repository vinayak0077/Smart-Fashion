// @path: src/admin/lib/coupon-model.js
// Pure rules for the admin Coupons module. No network, no page code.
// The browser only checks and explains. The database (quote_cart, create_order_tx)
// decides the real discount; the admin functions check every write again.

export const COUPON_STATE_LABELS = Object.freeze({
  active: 'Active',
  scheduled: 'Scheduled',
  expired: 'Expired',
  disabled: 'Disabled',
  used_up: 'Fully used',
});

export const COUPON_FILTERS = Object.freeze(['all', 'active', 'scheduled', 'expired', 'disabled', 'used_up']);

export const COUPON_FILTER_LABELS = Object.freeze({
  all: 'All coupons',
  active: 'Active',
  scheduled: 'Scheduled',
  expired: 'Expired',
  disabled: 'Disabled',
  used_up: 'Fully used',
});

export const COUPON_SORT_FIELDS = Object.freeze(['created_at', 'code', 'ends_at', 'starts_at', 'used_count']);

export const COUPON_TYPE_LABELS = Object.freeze({ percent: 'Percentage off', fixed: 'Fixed amount off' });

export const CODE_MIN = 3;
export const CODE_MAX = 32;
export const DESCRIPTION_MAX = 200;
export const USAGE_LIMIT_MAX = 1000000;
export const PER_USER_LIMIT_MAX = 100;
export const MAX_MINOR = 100000000; // Rs 10,00,000 as an upper sanity limit

const IST_OFFSET_MIN = 330;

export function couponStateLabel(state) {
  return COUPON_STATE_LABELS[state] || 'Unknown';
}

export function cleanFilter(v) {
  return COUPON_FILTERS.includes(v) ? v : 'all';
}

export function cleanSortField(v) {
  return COUPON_SORT_FIELDS.includes(v) ? v : 'created_at';
}

function toMs(v) {
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

/** The word shown for a coupon. Worked out, never stored. Expired means ends_at <= now. */
export function couponState(row, now = new Date()) {
  if (!row || row.is_active === false) return 'disabled';
  const nowMs = toMs(now) ?? Date.now();
  const start = toMs(row.starts_at);
  const end = toMs(row.ends_at);
  if (end !== null && end <= nowMs) return 'expired';
  if (start !== null && start > nowMs) return 'scheduled';
  const limit = Number(row.usage_limit);
  const used = Number(row.used_count || 0);
  if (Number.isFinite(limit) && limit > 0 && used >= limit) return 'used_up';
  return 'active';
}

/** Whole rupees with up to 2 decimals -> paise. "1,299.50" -> 129950. Bad input -> null. */
export function parseRupees(text) {
  if (typeof text === 'number') {
    return Number.isFinite(text) && text >= 0 ? Math.round(text * 100) : null;
  }
  if (typeof text !== 'string') return null;
  const t = text.replace(/[\s,₹]|rs\.?/gi, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [w, f = ''] = t.split('.');
  const minor = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return Number.isSafeInteger(minor) ? minor : null;
}

function wholeNumber(text) {
  if (typeof text === 'number') return Number.isInteger(text) ? text : null;
  if (typeof text !== 'string') return null;
  const t = text.trim();
  return /^\d+$/.test(t) ? Number(t) : null;
}

/** "12.5" -> 12.5 (the database keeps basis points, so 2 decimals at most). Bad input -> null. */
function parsePercent(text) {
  if (typeof text === 'number') return Number.isFinite(text) && Math.round(text * 100) === text * 100 ? text : null;
  if (typeof text !== 'string') return null;
  const t = text.trim();
  return /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Number(t) : null;
}

function blank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

/** "2026-11-12T10:30" typed in India time -> ISO UTC. Blank or bad -> null. */
export function istLocalToIso(text) {
  if (blank(text)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(text).trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET_MIN * 60000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  // reject 31 Feb style overflow
  const back = new Date(ms + IST_OFFSET_MIN * 60000);
  if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return date.toISOString();
}

/** ISO UTC -> "YYYY-MM-DDTHH:mm" in India time, for a datetime-local box. */
export function isoToIstLocal(iso) {
  const ms = toMs(iso);
  if (ms === null) return '';
  return new Date(ms + IST_OFFSET_MIN * 60000).toISOString().slice(0, 16);
}

export function normalizeCode(text) {
  return String(text ?? '').trim().toUpperCase();
}

/**
 * Check the form values. Form fields (all text or booleans from the page):
 * code, description, type, percent, amount, min_order, max_discount,
 * starts_at, ends_at (datetime-local text, India time), usage_limit, per_user_limit,
 * first_order_only, excludes_discounted_items, is_active.
 * Returns { ok, errors: { field: message }, value } where value holds paise and ISO times.
 */
export function validateCoupon(form) {
  const f = form || {};
  const errors = {};
  const code = normalizeCode(f.code);
  if (code.length < CODE_MIN || code.length > CODE_MAX) {
    errors.code = `Use ${CODE_MIN} to ${CODE_MAX} characters.`;
  } else if (!/^[A-Z0-9_-]+$/.test(code)) {
    errors.code = 'Use only letters, numbers, hyphen and underscore.';
  }

  const description = String(f.description ?? '').trim();
  if (description.length > DESCRIPTION_MAX) errors.description = `Keep it under ${DESCRIPTION_MAX} characters.`;

  const type = f.type;
  let percent = null;
  let amountMinor = null;
  if (type !== 'percent' && type !== 'fixed') {
    errors.type = 'Choose percentage or fixed amount.';
  } else if (type === 'percent') {
    percent = parsePercent(f.percent);
    if (percent === null || percent < 0.01 || percent > 100) errors.percent = 'Enter a number from 0.01 to 100 (up to 2 decimals).';
  } else {
    amountMinor = parseRupees(f.amount);
    if (amountMinor === null || amountMinor < 100) errors.amount = 'Enter an amount of at least Rs 1 (up to 2 decimals).';
    else if (amountMinor > MAX_MINOR) errors.amount = 'That amount is too large.';
  }

  let minOrder = 0;
  if (!blank(f.min_order)) {
    minOrder = parseRupees(f.min_order);
    if (minOrder === null) errors.min_order = 'Enter an amount in rupees, for example 999 or 999.50.';
    else if (minOrder > MAX_MINOR) errors.min_order = 'That amount is too large.';
  }

  let maxDiscount = null;
  if (!blank(f.max_discount)) {
    if (type === 'fixed') {
      errors.max_discount = 'A maximum discount applies only to percentage coupons.';
    } else {
      maxDiscount = parseRupees(f.max_discount);
      if (maxDiscount === null || maxDiscount < 100) errors.max_discount = 'Enter an amount of at least Rs 1, or leave it empty.';
      else if (maxDiscount > MAX_MINOR) errors.max_discount = 'That amount is too large.';
    }
  }

  let startsAt = null;
  let endsAt = null;
  if (!blank(f.starts_at)) {
    startsAt = istLocalToIso(f.starts_at);
    if (!startsAt) errors.starts_at = 'Enter a valid start date and time.';
  }
  if (!blank(f.ends_at)) {
    endsAt = istLocalToIso(f.ends_at);
    if (!endsAt) errors.ends_at = 'Enter a valid end date and time.';
  }
  if (startsAt && endsAt && toMs(endsAt) <= toMs(startsAt)) errors.ends_at = 'The end must be after the start.';

  let usageLimit = null;
  if (!blank(f.usage_limit)) {
    usageLimit = wholeNumber(f.usage_limit);
    if (usageLimit === null || usageLimit < 1 || usageLimit > USAGE_LIMIT_MAX) {
      errors.usage_limit = `Enter a whole number from 1 to ${USAGE_LIMIT_MAX}, or leave it empty.`;
    }
  }
  let perUserLimit = null;
  if (!blank(f.per_user_limit)) {
    perUserLimit = wholeNumber(f.per_user_limit);
    if (perUserLimit === null || perUserLimit < 1 || perUserLimit > PER_USER_LIMIT_MAX) {
      errors.per_user_limit = `Enter a whole number from 1 to ${PER_USER_LIMIT_MAX}, or leave it empty.`;
    } else if (usageLimit !== null && !errors.usage_limit && perUserLimit > usageLimit) {
      errors.per_user_limit = 'The per-customer limit cannot be more than the total limit.';
    }
  }

  const value = {
    code,
    description,
    type,
    percent,
    amount_minor: amountMinor,
    min_order_minor: minOrder,
    max_discount_minor: maxDiscount,
    starts_at: startsAt,
    ends_at: endsAt,
    usage_limit: usageLimit,
    per_user_limit: perUserLimit,
    first_order_only: Boolean(f.first_order_only),
    excludes_discounted_items: Boolean(f.excludes_discounted_items),
    is_active: f.is_active === undefined ? true : Boolean(f.is_active),
  };
  return { ok: Object.keys(errors).length === 0, errors, value };
}

function money(minor) {
  const rupees = Math.trunc(minor / 100);
  const paise = minor % 100;
  const whole = String(rupees).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `Rs ${whole}${paise ? '.' + String(paise).padStart(2, '0') : ''}`;
}

const DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

function when(iso) {
  const ms = toMs(iso);
  return ms === null ? '' : DATE_FMT.format(new Date(ms));
}

/** A plain-words summary of a checked value (the output of validateCoupon().value). */
export function couponSummary(v) {
  if (!v || !v.type) return '';
  const parts = [];
  if (v.type === 'percent') {
    let s = `${v.percent}% off`;
    if (v.max_discount_minor) s += `, up to ${money(v.max_discount_minor)}`;
    parts.push(s);
  } else {
    parts.push(`${money(v.amount_minor)} off`);
  }
  parts.push(v.min_order_minor ? `on orders of ${money(v.min_order_minor)} or more` : 'with no minimum order');
  if (v.excludes_discounted_items) parts.push('not on items that already have a sale price');
  if (v.first_order_only) parts.push("for a customer's first order only");
  let s = parts.join(', ') + '.';
  if (v.starts_at && v.ends_at) s += ` Valid from ${when(v.starts_at)} to ${when(v.ends_at)}.`;
  else if (v.starts_at) s += ` Valid from ${when(v.starts_at)}, with no end date.`;
  else if (v.ends_at) s += ` Valid until ${when(v.ends_at)}.`;
  else s += ' No start or end date.';
  if (v.usage_limit) s += ` Can be used ${v.usage_limit} time${v.usage_limit === 1 ? '' : 's'} in total.`;
  if (v.per_user_limit) s += ` Each customer may use it ${v.per_user_limit} time${v.per_user_limit === 1 ? '' : 's'}.`;
  return s;
}

/** Soft warnings about a checked value. They never block saving. */
export function couponWarnings(v, now = new Date()) {
  const out = [];
  if (!v || !v.type) return out;
  if (v.type === 'fixed' && v.min_order_minor && v.amount_minor >= v.min_order_minor) {
    out.push('The discount is as large as the minimum order, so the order would cost almost nothing.');
  }
  if (v.type === 'fixed' && !v.min_order_minor && v.amount_minor >= 100000) {
    out.push('A large fixed discount with no minimum order: consider setting a minimum order.');
  }
  if (v.type === 'percent' && v.percent === 100) out.push('100% off makes orders free (shipping may still be charged).');
  if (v.type === 'percent' && v.percent >= 50 && !v.max_discount_minor) {
    out.push('A big percentage with no maximum discount can be expensive on large orders.');
  }
  if (!v.ends_at && !v.usage_limit) out.push('No end date and no usage limit: this coupon never stops by itself.');
  if (v.ends_at && toMs(v.ends_at) <= (toMs(now) ?? Date.now())) out.push('The end date is already in the past.');
  if (!v.per_user_limit && !v.first_order_only) out.push('One customer can use it again and again: consider a per-customer limit.');
  return out;
}

/** "12 of 100 used" / "12 used (no limit)". */
export function usageWords(used, limit) {
  const u = Number(used) || 0;
  const l = Number(limit);
  if (Number.isFinite(l) && l > 0) return `${u} of ${l} used`;
  return `${u} used (no limit)`;
}

/** A used coupon must not be deleted or have its code changed. */
export function canDelete(row) {
  return Number(row?.used_count || 0) === 0;
}
export function canChangeCode(row) {
  return !row || Number(row.used_count || 0) === 0;
}

export function canManageCoupons(permissions) {
  return Array.isArray(permissions) && permissions.includes('coupons.manage');
}
export function canViewCoupons(permissions) {
  return canManageCoupons(permissions);
}

/** Row -> form values for editing (the reverse of validateCoupon). */
export function formFromRow(row) {
  const r = row || {};
  const minor = (n) => (n === null || n === undefined ? '' : (Number(n) / 100).toFixed(2).replace(/\.00$/, ''));
  return {
    code: r.code || '',
    description: r.description || '',
    type: r.type || 'percent',
    percent: r.type === 'percent' && r.percent !== null && r.percent !== undefined ? String(Number(r.percent)) : '',
    amount: r.type === 'fixed' ? minor(r.amount_minor) : '',
    min_order: minor(r.min_order_minor || null),
    max_discount: minor(r.max_discount_minor),
    starts_at: isoToIstLocal(r.starts_at),
    ends_at: isoToIstLocal(r.ends_at),
    usage_limit: r.usage_limit ? String(r.usage_limit) : '',
    per_user_limit: r.per_user_limit ? String(r.per_user_limit) : '',
    first_order_only: Boolean(r.first_order_only),
    excludes_discounted_items: Boolean(r.excludes_discounted_items),
    is_active: r.is_active !== false,
  };
}
// END OF FILE
