// Rate limiting for Edge Functions. Counts hits in the database (edge_rate_limit, migration 002700).
// The database only ever sees a hash of the caller (IP, email, ...), never the raw value.
// If the counter itself fails, the request is REFUSED (safer than letting abuse through).

import { adminClient } from './clients.ts';
import { sha256Hex } from './crypto.ts';
import { AppError, fromDbError } from './errors.ts';
import { getEnv } from './env.ts';

/** A stable hash for "this caller" in this bucket. Parts are joined with a separator that cannot appear in an IP or email. */
export async function rateKey(...parts: string[]): Promise<string> {
  const salt = getEnv('RATE_LIMIT_SALT') || 'sf';
  return sha256Hex([salt, ...parts.map((p) => p.trim().toLowerCase())].join('\u0001'));
}

/**
 * Counts one hit. Throws RATE_LIMITED (with retry_after_seconds) when the caller is over the limit.
 * bucket: lowercase name such as 'coupon', 'guest-lookup', 'create-order'.
 */
export async function enforceRateLimit(bucket: string, keyParts: string[], max: number, windowSeconds: number): Promise<void> {
  const { data, error } = await adminClient().rpc('edge_rate_limit', {
    p_bucket: bucket,
    p_key_hash: await rateKey(bucket, ...keyParts),
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) throw fromDbError(error);
  if (!data || data.allowed !== true) {
    const retry = typeof data?.retry_after_seconds === 'number' ? data.retry_after_seconds : windowSeconds;
    throw new AppError('RATE_LIMITED', undefined, { retry_after_seconds: retry });
  }
}

// END OF FILE
