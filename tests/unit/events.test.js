import { describe, it, expect, vi } from 'vitest';
import { createEventBus, EVENTS } from '../../src/core/events.js';

describe('events', () => {
  it('delivers payloads and supports unsubscribe', () => {
    const bus = createEventBus();
    const fn = vi.fn();
    const stop = bus.on(EVENTS.CART_CHANGED, fn);
    bus.emit('cart:changed', { count: 2 });
    stop();
    bus.emit('cart:changed', { count: 3 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ count: 2 });
  });
  it('once() fires a single time', () => {
    const bus = createEventBus();
    const fn = vi.fn();
    bus.once('auth:changed', fn);
    bus.emit('auth:changed', 1);
    bus.emit('auth:changed', 2);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('a broken listener does not stop the others', () => {
    const bus = createEventBus();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    bus.on('x', () => {
      throw new Error('boom');
    });
    bus.on('x', good);
    bus.emit('x');
    expect(good).toHaveBeenCalled();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it('rejects non-function handlers and uses the documented event names', () => {
    expect(() => createEventBus().on('x', 'nope')).toThrow(TypeError);
    expect(EVENTS).toEqual({
      AUTH_CHANGED: 'auth:changed',
      CART_CHANGED: 'cart:changed',
      WISHLIST_CHANGED: 'wishlist:changed',
    });
  });
});
