import { getConfig } from './index.js';

/**
 * Feature flags derived from configuration (not from the database).
 * A feature is "on" only when its public key is really set.
 * Database-driven switches (for example Cash on Delivery) live in admin settings, not here.
 */
export function getFeatures(env = import.meta.env) {
  const config = getConfig(env);
  return Object.freeze({
    online: Boolean(config.razorpayKeyId), // Razorpay checkout can be opened
    captcha: Boolean(config.captchaSiteKey), // CAPTCHA widgets can be rendered
    monitoring: Boolean(config.sentryDsn), // error monitoring adapter is enabled
  });
}
