/**
 * events.js  -  a tiny publish/subscribe bus (PART 3.10).
 * Standard events: 'auth:changed', 'cart:changed', 'wishlist:changed'.
 * One broken listener never stops the others.
 */
export const EVENTS = Object.freeze({
  AUTH_CHANGED: 'auth:changed',
  CART_CHANGED: 'cart:changed',
  WISHLIST_CHANGED: 'wishlist:changed',
});

/** Create an independent bus (the app uses the shared one below; tests make their own). */
export function createEventBus() {
  const listeners = new Map();

  function on(event, handler) {
    if (typeof handler !== 'function') throw new TypeError('on(): handler must be a function');
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return () => off(event, handler); // call the returned function to unsubscribe
  }

  function off(event, handler) {
    const set = listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) listeners.delete(event);
  }

  function once(event, handler) {
    const stop = on(event, (payload) => {
      stop();
      handler(payload);
    });
    return stop;
  }

  function emit(event, payload) {
    for (const handler of [...(listeners.get(event) ?? [])]) {
      try {
        handler(payload);
      } catch (error) {
        console.error(`Listener for "${event}" failed`, error);
      }
    }
  }

  return { on, off, once, emit };
}

export const bus = createEventBus();
export const { on, off, once, emit } = bus;
