// @path: src/adapters/shipping/provider-interface.js
/**
 * Shipping-provider interface, kept for later (PART 7 section 12, D21). At launch tracking is added BY HAND by staff on
 * the order (Orders module), and nothing here talks to a courier. The shop never pretends that a tracking number was
 * synchronised with a courier.
 * A future adapter (Shiprocket, Delhivery, ...) is a server-side function that implements these methods. Nothing imports
 * this file yet.
 *
 * @typedef {object} ShippingProvider
 * @property {string} key                                   short name, e.g. "manual"
 * @property {(order: object) => Promise<{ tracking_number: string, courier_name: string }>} createShipment
 * @property {(trackingNumber: string) => Promise<{ status: string, events: object[] }>} getTracking
 */

/** The only provider today: a person types the courier and tracking number. It creates nothing and fetches nothing. */
export const MANUAL_PROVIDER = Object.freeze({
  key: 'manual',
  supportsAutomaticTracking: false,
});

/** @param {Partial<ShippingProvider>} provider @returns {string[]} names of missing methods (empty = complete) */
export function missingProviderMethods(provider) {
  return ['createShipment', 'getTracking'].filter((name) => typeof provider?.[name] !== 'function');
}
// END OF FILE
