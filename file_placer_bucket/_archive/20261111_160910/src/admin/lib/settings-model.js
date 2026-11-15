// @path: src/admin/lib/settings-model.js
// Store Settings (Phase 8-N): the editable settings, their rules, and helpers.
// Pure functions only: no browser, no network. The database repeats every rule (it is the real check).
// Keys are an allow-list: a key not listed here cannot be saved. No secrets live here, ever.

export const SETTING_TYPES = ['text', 'multiline', 'email', 'phone', 'gstin', 'url', 'url_or_path', 'int', 'rupees', 'bool', 'markdown', 'links'];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const MAX_RUPEES = 1000000;
const MAX_LINKS = 8;

export const SETTINGS_SECTIONS = [
  {
    id: 'store',
    title: 'Store details',
    intro: 'Shown in the site footer, contact page and emails. Leave a box empty to hide it.',
    fields: [
      { key: 'store_name', scope: 'public', type: 'text', label: 'Store name', required: true, max: 80, help: 'The brand name shown in the header, footer and browser tab.' },
      { key: 'store_tagline', scope: 'public', type: 'text', label: 'Tagline', max: 120, help: 'One short line under the store name.' },
      { key: 'logo_url', scope: 'public', type: 'url_or_path', label: 'Logo address', max: 300, help: 'A https:// address, or a path such as /logo.svg. Upload the file to your site first.' },
      { key: 'seller_support_email', scope: 'public', type: 'email', label: 'Support email', max: 120, help: 'Customers write here.' },
      { key: 'seller_support_phone', scope: 'public', type: 'phone', label: 'Support phone', max: 20, help: 'Example: +91 98765 43210' },
      { key: 'business_hours', scope: 'public', type: 'text', label: 'Business hours', max: 120, help: 'Example: Mon to Sat, 10 am to 6 pm IST' },
      { key: 'social_links', scope: 'public', type: 'links', label: 'Social links', max: 2000, maxItems: MAX_LINKS, help: 'One per line as: Label | https://address (up to 8, https only).' }
    ]
  },
  {
    id: 'seller',
    title: 'Seller and invoice details',
    intro: 'Printed on invoices and in the footer. Ask your accountant to confirm these before launch.',
    fields: [
      { key: 'seller_legal_name', scope: 'public', type: 'text', label: 'Legal seller name', max: 120, help: 'The registered business name.' },
      { key: 'seller_address', scope: 'public', type: 'multiline', label: 'Seller address', max: 300, help: 'Full registered address.' },
      { key: 'seller_gstin', scope: 'public', type: 'gstin', label: 'GSTIN', max: 15, help: '15 characters, for example 22AAAAA0000A1Z5. Capital letters are added for you.' },
      { key: 'seller_state', scope: 'public', type: 'text', label: 'Seller state', max: 60, help: 'Must be written exactly like the state in your serviceable PIN codes: it decides GST type.' },
      { key: 'seller_grievance_contact', scope: 'public', type: 'text', label: 'Grievance contact', max: 200, help: 'Name and email or phone of the person who handles complaints.' }
    ]
  },
  {
    id: 'payments',
    title: 'Cash on Delivery',
    intro: 'Online payment methods are handled by Razorpay (see Integrations below). These control Cash on Delivery only.',
    fields: [
      { key: 'cod_charge_minor', scope: 'public', type: 'rupees', label: 'Cash on Delivery charge (rupees)', help: 'Added to COD orders. Type 0 for no charge. Empty means "not set up yet".' },
      { key: 'cod_needs_staff_confirmation', scope: 'private', type: 'bool', label: 'Staff must confirm Cash on Delivery orders', defaultValue: false, help: 'When on, a new COD order waits until a staff member confirms it.' },
      { key: 'cod_confirmation_hours', scope: 'private', type: 'int', label: 'Hours to wait for COD confirmation', min: 1, max: 720, defaultValue: 72, help: 'After this many hours an unconfirmed COD order is released.' }
    ]
  },
  {
    id: 'orders',
    title: 'Orders, returns and stock',
    intro: 'Rules the checkout and returns flow follow.',
    fields: [
      { key: 'return_window_days', scope: 'public', type: 'int', label: 'Return window (days)', min: 0, max: 365, defaultValue: 7, help: 'Days after delivery in which a customer may ask for a return.' },
      { key: 'stock_reservation_minutes', scope: 'private', type: 'int', label: 'Stock hold time at checkout (minutes)', min: 1, max: 1440, defaultValue: 30, help: 'How long items are held while a customer pays.' },
      { key: 'new_arrivals_days', scope: 'public', type: 'int', label: 'New arrivals window (days)', min: 1, max: 365, defaultValue: 30, help: 'Products added within this many days count as new.' }
    ]
  },
  {
    id: 'policies',
    title: 'Shipping and returns text',
    intro: 'Shown on every product page. Markdown is allowed. Leave empty to hide the section.',
    fields: [
      { key: 'product_shipping_info_md', scope: 'public', type: 'markdown', label: 'Shipping information', max: 5000, help: 'Delivery times, charges, areas.' },
      { key: 'product_returns_info_md', scope: 'public', type: 'markdown', label: 'Returns information', max: 5000, help: 'A short summary. The full policy is a content page.' }
    ]
  },
  {
    id: 'seo',
    title: 'Search engine defaults',
    intro: 'Used on pages that have no title or description of their own (read by the SEO step in Phase 9).',
    fields: [
      { key: 'seo_default_title', scope: 'public', type: 'text', label: 'Default page title', max: 70, help: 'About 60 characters is best.' },
      { key: 'seo_default_description', scope: 'public', type: 'text', label: 'Default description', max: 160, help: 'About 155 characters is best.' },
      { key: 'seo_share_image_url', scope: 'public', type: 'url_or_path', label: 'Default share image', max: 300, help: 'Picture shown when a link is shared (1200 x 630 works well).' }
    ]
  }
];

// Facts shown on the page but NOT editable, with the reason (honest: no fake switches).
export const READ_ONLY_FACTS = [
  { label: 'Currency', value: 'Indian rupee (INR)', why: 'The store is India-only in version 1.' },
  { label: 'Language and region', value: 'English, India (en-IN)', why: 'Fixed in version 1.' },
  { label: 'Time zone', value: 'India Standard Time (Asia/Kolkata)', why: 'All times are shown in IST.' },
  { label: 'Tax (GST)', value: 'Worked out by the server', why: 'Tax is never calculated in the browser. Rates are reference data: ask your accountant before changing them.' },
  { label: 'Order number format', value: 'Set by the database', why: 'Changing it later could create duplicate numbers.' },
  { label: 'Low-stock levels', value: 'Set per item', why: 'Edit them on the Inventory page.' },
  { label: 'Shipping charges and PIN codes', value: 'Shipping page', why: 'Edit them on the Shipping page.' },
  { label: 'Announcement messages', value: 'Content page', why: 'Edit them on the Content page.' }
];

const ALL_FIELDS = SETTINGS_SECTIONS.flatMap((s) => s.fields);
export const ALL_KEYS = ALL_FIELDS.map((f) => f.key);

export function getField(key) { return ALL_FIELDS.find((f) => f.key === key) || null; }
export function isKnownKey(key) { return ALL_KEYS.includes(key); }
export function getSection(id) { return SETTINGS_SECTIONS.find((s) => s.id === id) || null; }

// ---- money ----
export function rupeesTextToPaise(text) {
  const t = String(text ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  const rupees = Number(whole);
  if (rupees > MAX_RUPEES) return null;
  return rupees * 100 + Number((frac + '00').slice(0, 2));
}
export function paiseToRupeesText(paise) {
  if (!Number.isInteger(paise) || paise < 0) return '';
  const r = Math.floor(paise / 100); const p = paise % 100;
  return p === 0 ? String(r) : `${r}.${String(p).padStart(2, '0')}`;
}

// ---- social links ----
export function parseLinksText(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > MAX_LINKS) return { ok: false, error: `Use at most ${MAX_LINKS} links.` };
  const out = [];
  for (const line of lines) {
    const i = line.indexOf('|');
    if (i < 1) return { ok: false, error: `"${line.slice(0, 40)}": write it as Label | https://address` };
    const label = line.slice(0, i).trim(); const url = line.slice(i + 1).trim();
    if (!label || label.length > 40) return { ok: false, error: 'Each label must be 1 to 40 characters.' };
    if (!/^https:\/\/[^\s]+\.[^\s]+$/i.test(url) || url.length > 300) return { ok: false, error: `"${label}": the address must start with https://` };
    out.push({ label, url });
  }
  return { ok: true, value: out };
}
export function linksToText(list) {
  if (!Array.isArray(list)) return '';
  return list.filter((l) => l && l.label && l.url).map((l) => `${l.label} | ${l.url}`).join('\n');
}

// ---- one value ----
// Returns { ok: true, value } (value null = "not set") or { ok: false, error }.
export function validateField(field, raw) {
  if (!field) return { ok: false, error: 'Unknown setting.' };
  const type = field.type;
  if (type === 'bool') {
    if (raw === true || raw === 'true') return { ok: true, value: true };
    if (raw === false || raw === 'false') return { ok: true, value: false };
    return { ok: false, error: 'Choose On or Off.' };
  }
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  if (text === '') {
    return field.required ? { ok: false, error: `${field.label} is required.` } : { ok: true, value: null };
  }
  const tooLong = field.max && text.length > field.max && type !== 'int' && type !== 'rupees';
  if (tooLong) return { ok: false, error: `${field.label} must be at most ${field.max} characters.` };
  switch (type) {
    case 'text': case 'multiline': case 'markdown':
      if (type === 'text' && /[\r\n]/.test(text)) return { ok: false, error: `${field.label} must be on one line.` };
      return { ok: true, value: text };
    case 'email':
      return EMAIL_RE.test(text) ? { ok: true, value: text } : { ok: false, error: 'Enter a valid email address.' };
    case 'phone': {
      const digits = text.replace(/\D/g, '');
      return /^\+?[0-9 ()-]+$/.test(text) && digits.length >= 7 && digits.length <= 15
        ? { ok: true, value: text } : { ok: false, error: 'Enter a valid phone number (7 to 15 digits).' };
    }
    case 'gstin': {
      const g = text.toUpperCase().replace(/\s/g, '');
      return GSTIN_RE.test(g) ? { ok: true, value: g } : { ok: false, error: 'GSTIN must be 15 characters, like 22AAAAA0000A1Z5.' };
    }
    case 'url':
      return /^https:\/\/[^\s]+\.[^\s]+$/i.test(text) ? { ok: true, value: text } : { ok: false, error: 'The address must start with https://' };
    case 'url_or_path':
      return /^(https:\/\/[^\s]+\.[^\s]+|\/[^\s/][^\s]*)$/i.test(text) ? { ok: true, value: text } : { ok: false, error: 'Use a https:// address or a path starting with /' };
    case 'int': {
      if (!/^\d+$/.test(text)) return { ok: false, error: 'Enter a whole number.' };
      const n = Number(text);
      const min = field.min ?? 0; const max = field.max ?? Number.MAX_SAFE_INTEGER;
      return n >= min && n <= max ? { ok: true, value: n } : { ok: false, error: `Enter a number from ${min} to ${max}.` };
    }
    case 'rupees': {
      const p = rupeesTextToPaise(text);
      return p === null ? { ok: false, error: `Enter an amount in rupees from 0 to ${MAX_RUPEES} (at most 2 decimals).` } : { ok: true, value: p };
    }
    case 'links': {
      const r = parseLinksText(text);
      return r.ok ? { ok: true, value: r.value.length ? r.value : null } : r;
    }
    default:
      return { ok: false, error: 'Unsupported setting type.' };
  }
}

// Stored value -> text for a form box.
export function toFormValue(field, stored) {
  if (field.type === 'bool') return (stored === undefined || stored === null ? field.defaultValue === true : stored === true) ? 'true' : 'false';
  if (stored === undefined || stored === null) return '';
  if (field.type === 'rupees') return paiseToRupeesText(stored);
  if (field.type === 'links') return linksToText(stored);
  return String(stored);
}

// Stored value -> short text for display (read-only views).
export function displayValue(field, stored) {
  if (stored === undefined || stored === null || stored === '') return 'Not set';
  if (field.type === 'bool') return stored === true ? 'On' : 'Off';
  if (field.type === 'rupees') return `₹${paiseToRupeesText(stored)}`;
  if (field.type === 'links') return Array.isArray(stored) ? `${stored.length} link(s)` : 'Not set';
  return String(stored);
}

// Compare a section's form boxes with what is stored.
// stored: { key: { value, version } }   form: { key: text }
// Returns { changes: [{ key, scope, value, expected_version }], errors: { key: message } }
export function buildSectionChanges(section, stored, form) {
  const changes = []; const errors = {};
  for (const field of section.fields) {
    if (!(field.key in form)) continue;
    const r = validateField(field, form[field.key]);
    if (!r.ok) { errors[field.key] = r.error; continue; }
    const current = stored?.[field.key];
    const before = current ? current.value : null;
    const same = JSON.stringify(before ?? null) === JSON.stringify(r.value ?? null)
      || (field.type === 'bool' && !current && r.value === (field.defaultValue === true));
    if (same) continue;
    changes.push({ key: field.key, scope: field.scope, value: r.value, expected_version: current ? current.version : null });
  }
  return { changes, errors };
}
// END OF FILE
