/**
 * support-form-state.js (PLAN_P6 007, edited by 046): checks for the contact form and ticket replies (PART 5.10.6). The server checks again.
 * The table support_requests has `category` and `subject` (no type column), so toSupportPayload() maps the 9 form types to a
 * category and builds the subject (DECISIONS_LOG P6-02).
 */

export const SUPPORT_TYPES = Object.freeze([
  { key: 'order_inquiry', label: 'Order inquiry' },
  { key: 'shipping_issue', label: 'Shipping or delivery issue' },
  { key: 'cancellation_request', label: 'Cancellation request' },
  { key: 'return_refund', label: 'Return or refund inquiry' },
  { key: 'exchange_request', label: 'Exchange request' },
  { key: 'product_question', label: 'Product question' },
  { key: 'payment_issue', label: 'Payment issue' },
  { key: 'account_problem', label: 'Account problem' },
  { key: 'general_feedback', label: 'General feedback' },
]);

/** Form type -> support_requests.category (allowed: general, order, payment, shipping, return, product, account, other). */
export const SUPPORT_CATEGORY_BY_TYPE = Object.freeze({
  order_inquiry: 'order',
  shipping_issue: 'shipping',
  cancellation_request: 'order',
  return_refund: 'return',
  exchange_request: 'return',
  product_question: 'product',
  payment_issue: 'payment',
  account_problem: 'account',
  general_feedback: 'general',
});

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 2000;
export const ATTACHMENT_RULES = Object.freeze({ maxBytes: 5 * 1024 * 1024, types: Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {{ name?: string, email?: string, phone?: string, type?: string, order_number?: string, message?: string, attachment?: { size: number, type: string }|null }} values
 * @returns {{ ok: boolean, errors: Record<string,string>, clean: object }}
 */
export function validateSupportForm(values = {}) {
  const errors = {};
  const name = String(values.name || '').trim();
  const email = String(values.email || '').trim();
  const phoneRaw = String(values.phone || '').trim();
  const orderNumber = String(values.order_number || '').trim().toUpperCase();
  const message = String(values.message || '').trim();

  if (!name) errors.name = 'Enter your name.';
  else if (name.length > 100) errors.name = 'Name can be at most 100 characters.';
  if (!email) errors.email = 'Enter your email.';
  else if (email.length > 254 || !EMAIL.test(email)) errors.email = 'Enter a valid email.';

  let phone = '';
  if (phoneRaw) {
    const digits = phoneRaw.replace(/[\s-]/g, '').replace(/^(\+91|0)/, '');
    if (/^[6-9]\d{9}$/.test(digits)) phone = digits;
    else errors.phone = 'Enter a 10 digit mobile number, or leave it empty.';
  }

  if (!SUPPORT_TYPES.some((t) => t.key === values.type)) errors.type = 'Choose what your request is about.';
  if (orderNumber && !/^[A-Z0-9-]{3,30}$/.test(orderNumber)) errors.order_number = 'Order numbers use letters, digits and dashes.';

  if (message.length < MESSAGE_MIN) errors.message = `Write at least ${MESSAGE_MIN} characters.`;
  else if (message.length > MESSAGE_MAX) errors.message = `Messages can be at most ${MESSAGE_MAX} characters.`;

  const file = values.attachment || null;
  if (file) {
    if (!ATTACHMENT_RULES.types.includes(file.type)) errors.attachment = 'Attach a JPG, PNG, WebP or PDF file.';
    else if (!(file.size > 0) || file.size > ATTACHMENT_RULES.maxBytes) errors.attachment = 'The file must be 5 MB or smaller.';
  }

  return { ok: Object.keys(errors).length === 0, errors, clean: { name, email, phone, type: values.type || '', order_number: orderNumber, message } };
}

/** A reply on an existing ticket: only the message is checked. */
export function validateReply(text) {
  const message = String(text || '').trim();
  if (message.length < 2) return { ok: false, error: 'Write your reply.', clean: '' };
  if (message.length > MESSAGE_MAX) return { ok: false, error: `Replies can be at most ${MESSAGE_MAX} characters.`, clean: '' };
  return { ok: true, error: '', clean: message };
}

/**
 * Turns the `clean` object of validateSupportForm() into what the submit-support function expects:
 * { name, email, phone, category, subject, order_number, message }. Unknown types fall back to category 'other'.
 */
export function toSupportPayload(clean = {}) {
  const type = SUPPORT_TYPES.find((t) => t.key === clean.type);
  const category = SUPPORT_CATEGORY_BY_TYPE[clean.type] || 'other';
  const label = type ? type.label : 'Support request';
  const orderNumber = String(clean.order_number || '').trim();
  const subject = (orderNumber ? `${label} - ${orderNumber}` : label).slice(0, 200);
  return {
    name: clean.name || '',
    email: clean.email || '',
    phone: clean.phone || '',
    category,
    subject,
    order_number: orderNumber,
    message: clean.message || '',
  };
}

// END OF FILE
