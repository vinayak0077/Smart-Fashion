// The wrapper every Edge Function uses: CORS, allowed methods, JSON body limit, one standard error format,
// request id for the log, and "no caching" headers. Handlers just return an object (sent as JSON, status 200)
// or throw AppError.

import { AppError, logError, toAppError, toErrorBody } from './errors.ts';
import { allowedOrigins } from './env.ts';

export type Ctx = { req: Request; requestId: string; ip: string; url: URL };
export type Handler = (ctx: Ctx) => Promise<unknown>;
export type HandleOptions = {
  /** Allowed HTTP methods. Default: POST only. */
  methods?: string[];
  /** Send CORS headers for browser callers. Default true. Turn off for server-to-server calls (the webhook). */
  cors?: boolean;
};

const BASE_HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

/** The caller's IP address as seen by the platform. 'unknown' when it cannot be read. */
export function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim() || 'unknown';
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

/** CORS headers for this request: only a website listed in ALLOWED_ORIGINS / SITE_URL gets an allow-origin header. */
export function corsHeadersFor(origin: string | null, allowed: string[]): Record<string, string> {
  const headers: Record<string, string> = { vary: 'Origin' };
  if (origin && allowed.includes(origin.replace(/\/+$/, ''))) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-headers'] = 'authorization, apikey, content-type, x-client-info';
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers['access-control-max-age'] = '600';
  }
  return headers;
}

export function jsonResponse(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...BASE_HEADERS, ...extra } });
}

/** Reads the raw request text with a size limit (used by the webhook, which needs the exact bytes for the signature). */
export async function readRawBody(req: Request, maxBytes = 65536): Promise<string> {
  const declared = Number(req.headers.get('content-length') || '0');
  if (declared > maxBytes) throw new AppError('VALIDATION_FAILED', 'The request is too large.');
  const text = await req.text();
  if (text.length > maxBytes) throw new AppError('VALIDATION_FAILED', 'The request is too large.');
  return text;
}

/** Reads a JSON object body (max 64 KB unless told otherwise). */
export async function readJson(req: Request, maxBytes = 65536): Promise<Record<string, unknown>> {
  const type = req.headers.get('content-type') || '';
  if (!type.toLowerCase().includes('application/json')) throw new AppError('VALIDATION_FAILED', 'Expected a JSON request.');
  const text = await readRawBody(req, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AppError('VALIDATION_FAILED', 'The request is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AppError('VALIDATION_FAILED', 'Expected a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

export function handle(handler: Handler, options: HandleOptions = {}): (req: Request) => Promise<Response> {
  const methods = options.methods || ['POST'];
  const useCors = options.cors !== false;

  return async (req: Request): Promise<Response> => {
    const requestId = crypto.randomUUID();
    const cors = useCors ? corsHeadersFor(req.headers.get('origin'), allowedOrigins()) : {};
    const common = { ...cors, 'x-request-id': requestId };

    if (req.method === 'OPTIONS' && useCors) {
      return new Response(null, { status: 204, headers: common });
    }
    if (!methods.includes(req.method)) {
      return jsonResponse(405, { error: { code: 'VALIDATION_FAILED', message: 'Method not allowed.' } }, { ...common, allow: methods.join(', ') });
    }

    try {
      const ctx: Ctx = { req, requestId, ip: clientIp(req), url: new URL(req.url) };
      const result = await handler(ctx);
      if (result instanceof Response) {
        for (const [k, v] of Object.entries(common)) result.headers.set(k, v);
        return result;
      }
      return jsonResponse(200, result === undefined ? { ok: true } : result, common);
    } catch (thrown) {
      const err = toAppError(thrown);
      if (err.code === 'SERVER_ERROR' || err.code === 'CONFIG_MISSING') logError(requestId, 'handler', thrown);
      const extra = { ...common };
      const retry = err.details?.retry_after_seconds;
      if (err.code === 'RATE_LIMITED' && typeof retry === 'number') (extra as Record<string, string>)['retry-after'] = String(retry);
      return jsonResponse(err.status, toErrorBody(err), extra);
    }
  };
}

// END OF FILE
