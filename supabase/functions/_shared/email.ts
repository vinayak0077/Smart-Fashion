// Provider-agnostic email adapter (D20) and the seven transactional templates.
// The rest of the code only calls emailConfigured(), renderEmail() and sendEmail(); to change provider, add one case to sendEmail().
// Supported provider today: EMAIL_PROVIDER=resend (needs EMAIL_API_KEY and EMAIL_FROM, e.g. "Smart Fashion <orders@yourdomain.com>").
// Optional: STORE_NAME (default "Smart Fashion"), SUPPORT_EMAIL (shown in the footer).
// Nothing here pretends a mail was sent: sendEmail() returns only after the provider accepted it, or throws EmailSendError.
// The rendering part is pure code (no network); sendEmail() is the only part that talks to a provider.

import { getEnv } from './env.ts';

export type EmailMessage = { to: string; subject: string; html: string; text: string; idempotencyKey?: string };
export type EmailSendResult = { provider: string; providerId: string | null };
export type Rendered = { subject: string; html: string; text: string };

export class EmailSendError extends Error {
  retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.name = 'EmailSendError';
    this.retryable = retryable;
  }
}

export const EMAIL_TEMPLATES = [
  'order_placed',
  'payment_failed',
  'order_shipped',
  'order_delivered',
  'return_update',
  'refund_processed',
  'support_reply',
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

/** True only when a provider is chosen and its key and sender address are set. Placeholders such as YOUR_... count as not set. */
export function emailConfigured(): boolean {
  return Boolean(getEnv('EMAIL_PROVIDER') && getEnv('EMAIL_API_KEY') && getEnv('EMAIL_FROM'));
}

// ---------------------------------------------------------------------------
// rendering
// ---------------------------------------------------------------------------
export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Whole paise to "₹1,499.00" with Indian digit grouping. For display only; no money maths happens here. */
export function formatRupees(minor: unknown): string {
  if (typeof minor !== 'number' || !Number.isSafeInteger(minor) || minor < 0) return '';
  const rupees = Math.floor(minor / 100);
  const paise = String(minor % 100).padStart(2, '0');
  const digits = String(rupees);
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `₹${grouped}.${paise}`;
}

/** Short plain text taken from the payload: control characters removed, trimmed, limited length. */
function str(value: unknown, max = 200): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

type Parts = { subject: string; heading: string; lines: string[] };

function parts(template: EmailTemplate, p: Record<string, unknown>): Parts {
  const order = str(p.order_number, 40);
  const orderRef = order ? ` ${order}` : '';
  const forOrder = order ? ` for order ${order}` : '';
  const amount = formatRupees(p.amount_minor);
  switch (template) {
    case 'order_placed':
      return {
        subject: `We’ve received your order${orderRef}`,
        heading: 'Thank you for your order',
        lines: [`We’ve received your order${orderRef}.`, amount ? `Order total: ${amount}.` : '', 'We’ll email you again when it ships.'],
      };
    case 'payment_failed':
      return {
        subject: `Your payment did not go through${order ? ` (order ${order})` : ''}`,
        heading: 'Payment not completed',
        lines: [`The payment for your order${orderRef} could not be completed.`, 'Your items are held for a short time. You can try paying again from your order page.'],
      };
    case 'order_shipped': {
      const courier = str(p.courier_name, 60);
      const tracking = str(p.tracking_number, 60);
      return {
        subject: `Your order${orderRef} has shipped`,
        heading: 'Your order is on its way',
        lines: [`Your order${orderRef} has shipped.`, courier ? `Courier: ${courier}.` : '', tracking ? `Tracking number: ${tracking}.` : ''],
      };
    }
    case 'order_delivered':
      return {
        subject: `Your order${orderRef} was delivered`,
        heading: 'Delivered',
        lines: [`Your order${orderRef} was delivered.`, 'If anything is not right, please contact us and we will help.'],
      };
    case 'return_update': {
      const status = str(p.status_label, 80);
      return {
        subject: `An update on your return${forOrder}`,
        heading: 'Return update',
        lines: [`There is an update on your return${forOrder}.`, status ? `Status: ${status}.` : '', str(p.note, 500)],
      };
    }
    case 'refund_processed':
      return {
        subject: `Your refund${forOrder} has been processed`,
        heading: 'Refund processed',
        lines: [
          amount ? `We have refunded ${amount}${forOrder}.` : `Your refund${forOrder} has been processed.`,
          'It can take a few working days to show in your account, depending on your bank.',
        ],
      };
    case 'support_reply': {
      const ticket = str(p.ticket_number, 40);
      return {
        subject: `Reply to your request${ticket ? ` ${ticket}` : ''}`,
        heading: 'We’ve replied to your request',
        lines: [str(p.body, 5000), ticket ? `Reference: ${ticket}. Reply to this email or use your account to continue.` : ''],
      };
    }
  }
}

/** Subject, HTML and plain text for a template. Every value from the payload is escaped. An unknown template is a permanent failure. */
export function renderEmail(template: string, payload: unknown): Rendered {
  if (!(EMAIL_TEMPLATES as readonly string[]).includes(template)) throw new EmailSendError('Unknown email template.', false);
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
  const store = getEnv('STORE_NAME') || 'Smart Fashion';
  const support = getEnv('SUPPORT_EMAIL');
  const t = parts(template as EmailTemplate, p);
  const lines = t.lines.filter((l) => l !== '');
  const footer = support ? `Questions? Write to ${support}.` : '';

  const text = [t.heading, '', ...lines, '', footer, store].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').trim();
  const paragraphs = lines.map((l) => `<p style="margin:0 0 12px;line-height:1.5">${escapeHtml(l).replace(/\n/g, '<br>')}</p>`).join('');
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#222">` +
    `<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(t.heading)}</h1>${paragraphs}` +
    (footer ? `<p style="margin:24px 0 0;font-size:13px;color:#666">${escapeHtml(footer)}</p>` : '') +
    `<p style="margin:8px 0 0;font-size:13px;color:#666">${escapeHtml(store)}</p></div>`;
  return { subject: t.subject.slice(0, 200), html, text };
}

// ---------------------------------------------------------------------------
// sending
// ---------------------------------------------------------------------------
/** Sends one email through the chosen provider. Returns only after the provider accepted it. Throws EmailSendError (retryable or not). */
export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  const provider = (getEnv('EMAIL_PROVIDER') || '').toLowerCase();
  const apiKey = getEnv('EMAIL_API_KEY');
  const from = getEnv('EMAIL_FROM');
  if (!provider || !apiKey || !from) throw new EmailSendError('Email is not configured.', true);

  switch (provider) {
    case 'resend':
      return sendWithResend(message, apiKey, from);
    default:
      // A provider name we have no code for will not fix itself on retry.
      throw new EmailSendError('This email provider is not supported yet.', false);
  }
}

async function sendWithResend(message: EmailMessage, apiKey: string, from: string): Promise<EmailSendResult> {
  const headers: Record<string, string> = { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' };
  if (message.idempotencyKey) headers['idempotency-key'] = message.idempotencyKey;
  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers,
      body: JSON.stringify({ from, to: [message.to], subject: message.subject, html: message.html, text: message.text }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new EmailSendError('The email provider could not be reached.', true);
  }
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = {};
  }
  if (!res.ok) {
    // Log the status only, never the body or the key. 429 and 5xx can work later; other 4xx (bad address, bad key, bad sender) will not.
    console.error(JSON.stringify({ level: 'error', where: 'email', provider: 'resend', status: res.status }));
    throw new EmailSendError(`The email provider refused the message (status ${res.status}).`, res.status === 429 || res.status >= 500);
  }
  return { provider: 'resend', providerId: typeof json.id === 'string' ? json.id : null };
}

// END OF FILE
