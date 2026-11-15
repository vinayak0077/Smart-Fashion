// Razorpay, server side only. Key ID and key secret come from Edge Function secrets (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET);
// the webhook secret is RAZORPAY_WEBHOOK_SECRET. Amounts are always whole paise (integers).
// Errors from Razorpay are logged by status and code only and reach the browser as PAYMENT_FAILED / NETWORK / NOT_FOUND.

import { AppError } from './errors.ts';
import { requireEnv } from './env.ts';
import { hmacSha256Hex, timingSafeEqual } from './crypto.ts';
import { parseRazorpayId } from './validate.ts';

const API = 'https://api.razorpay.com/v1';

export type RazorpayOrder = { id: string; amount: number; currency: string; status: string; receipt?: string | null };
export type RazorpayPayment = {
  id: string;
  order_id: string | null;
  status: string; // created | authorized | captured | refunded | failed
  amount: number;
  currency: string;
  method?: string | null;
  error_code?: string | null;
  error_description?: string | null;
};
export type RazorpayRefund = { id: string; payment_id: string; amount: number; status: string };

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<T> {
  const basic = btoa(`${requireEnv('RAZORPAY_KEY_ID')}:${requireEnv('RAZORPAY_KEY_SECRET')}`);
  let res: Response;
  try {
    res = await fetch(API + path, {
      method,
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/json', ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AppError('NETWORK');
  }
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = {};
  }
  if (!res.ok) {
    const code = (json.error as { code?: unknown } | undefined)?.code;
    console.error(JSON.stringify({ level: 'error', where: 'razorpay', method, status: res.status, code: typeof code === 'string' ? code : undefined }));
    if (res.status === 404) throw new AppError('NOT_FOUND');
    throw new AppError('PAYMENT_FAILED');
  }
  return json as T;
}

function assertAmount(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 100) {
    throw new AppError('VALIDATION_FAILED', 'The amount is not valid.');
  }
}

/** Creates the Razorpay order the browser checkout will pay. Amount comes from OUR stored order total. */
export async function createRazorpayOrder(amountMinor: number, receipt: string, notes: Record<string, string> = {}): Promise<RazorpayOrder> {
  assertAmount(amountMinor);
  return call<RazorpayOrder>('POST', '/orders', {
    amount: amountMinor,
    currency: 'INR',
    receipt: receipt.slice(0, 40),
    notes,
  });
}

/** Asks Razorpay itself what happened to a payment. The browser's word is never enough. */
export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  const id = parseRazorpayId(paymentId, 'pay', 'razorpay_payment_id');
  return call<RazorpayPayment>('GET', `/payments/${id}`);
}

/** Refund (full or partial). idempotencyKey stops a retry from refunding twice. */
export async function createRazorpayRefund(
  paymentId: string,
  amountMinor: number,
  receipt: string,
  idempotencyKey: string,
  notes: Record<string, string> = {},
): Promise<RazorpayRefund> {
  const id = parseRazorpayId(paymentId, 'pay', 'razorpay_payment_id');
  assertAmount(amountMinor);
  return call<RazorpayRefund>(
    'POST',
    `/payments/${id}/refund`,
    { amount: amountMinor, speed: 'normal', receipt: receipt.slice(0, 40), notes },
    { 'X-Refund-Idempotency': idempotencyKey },
  );
}

/** True when the signature (64 lowercase hex characters) equals HMAC-SHA256(secret, message). */
export async function signatureMatches(secret: string, message: string, signature: unknown): Promise<boolean> {
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
  return timingSafeEqual(await hmacSha256Hex(secret, message), signature);
}

/** The browser checkout returns razorpay_signature = HMAC(key secret, "<order_id>|<payment_id>"). */
export async function verifyCheckoutSignature(providerOrderId: string, providerPaymentId: string, signature: unknown): Promise<boolean> {
  return signatureMatches(requireEnv('RAZORPAY_KEY_SECRET'), `${providerOrderId}|${providerPaymentId}`, signature);
}

/** Webhooks send X-Razorpay-Signature = HMAC(webhook secret, exact raw request body). */
export async function verifyWebhookSignature(rawBody: string, signature: unknown): Promise<boolean> {
  return signatureMatches(requireEnv('RAZORPAY_WEBHOOK_SECRET'), rawBody, signature);
}

// END OF FILE
