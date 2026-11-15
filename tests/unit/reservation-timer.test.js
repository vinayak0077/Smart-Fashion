import { describe, expect, it, vi } from 'vitest';
import {
  countdownLabel,
  formatCountdown,
  secondsLeft,
  startReservationTimer,
} from '../../src/pages/lib/reservation-timer.js';

const END = Date.parse('2026-11-06T10:00:00Z');

/** A fake clock and a fake interval, so no real time passes. */
function fakeClock(start) {
  let t = start;
  let fn = null;
  return {
    now: () => t,
    setTimer: (f) => {
      fn = f;
      return 1;
    },
    clearTimer: vi.fn(() => {
      fn = null;
    }),
    advance(seconds) {
      for (let i = 0; i < seconds; i += 1) {
        t += 1000;
        fn?.();
      }
    },
    running: () => fn !== null,
  };
}

describe('secondsLeft', () => {
  it('counts whole seconds up, never below 0', () => {
    expect(secondsLeft('2026-11-06T10:00:00Z', END - 1500)).toBe(2);
    expect(secondsLeft('2026-11-06T10:00:00Z', END - 1000)).toBe(1);
    expect(secondsLeft('2026-11-06T10:00:00Z', END)).toBe(0);
    expect(secondsLeft('2026-11-06T10:00:00Z', END + 5000)).toBe(0);
  });
  it('accepts a Date and a number', () => {
    expect(secondsLeft(new Date(END), END - 3000)).toBe(3);
    expect(secondsLeft(END, END - 3000)).toBe(3);
  });
  it('returns null without a valid end time', () => {
    for (const bad of [null, undefined, '', 'not a date', NaN]) expect(secondsLeft(bad)).toBeNull();
  });
});

describe('formatCountdown / countdownLabel', () => {
  it('formats minutes and hours', () => {
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(1805)).toBe('30:05');
    expect(formatCountdown(3723)).toBe('1:02:03');
    expect(formatCountdown(-4)).toBe('0:00');
    expect(formatCountdown(NaN)).toBe('0:00');
  });
  it('speaks plainly', () => {
    expect(countdownLabel(0)).toMatch(/run out/);
    expect(countdownLabel(30)).toMatch(/less than a minute/i);
    expect(countdownLabel(61)).toBe('About 2 minutes left to complete your order.');
    expect(countdownLabel(60)).toBe('About 1 minute left to complete your order.');
  });
});

describe('startReservationTimer', () => {
  it('ticks every second and expires once', () => {
    const clock = fakeClock(END - 3000);
    const ticks = [];
    const onExpire = vi.fn();
    startReservationTimer({ endsAt: END, onTick: (s) => ticks.push(s), onExpire, ...clock });
    expect(ticks).toEqual([3]);
    clock.advance(5);
    expect(ticks).toEqual([3, 2, 1, 0]);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(clock.clearTimer).toHaveBeenCalled();
    expect(clock.running()).toBe(false);
  });

  it('expires at once when the time has already passed', () => {
    const clock = fakeClock(END + 10_000);
    const onExpire = vi.fn();
    const timer = startReservationTimer({ endsAt: END, onExpire, ...clock });
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(clock.running()).toBe(false);
    expect(timer.secondsLeft()).toBe(0);
  });

  it('does nothing without an end time', () => {
    const onTick = vi.fn();
    const timer = startReservationTimer({ endsAt: null, onTick, ...fakeClock(END) });
    expect(onTick).not.toHaveBeenCalled();
    expect(timer.secondsLeft()).toBeNull();
    expect(() => timer.stop()).not.toThrow();
  });

  it('stop() ends the ticks and is safe twice', () => {
    const clock = fakeClock(END - 10_000);
    const onTick = vi.fn();
    const timer = startReservationTimer({ endsAt: END, onTick, ...clock });
    clock.advance(2);
    timer.stop();
    timer.stop();
    const count = onTick.mock.calls.length;
    clock.advance(3);
    expect(onTick.mock.calls.length).toBe(count);
  });

  it('announces at 5 minutes, 1 minute and 0, once each', () => {
    const clock = fakeClock(END - 302_000);
    const heard = [];
    startReservationTimer({ endsAt: END, onAnnounce: (s) => heard.push(s), ...clock });
    clock.advance(302);
    expect(heard).toEqual([300, 60, 0]);
  });

  it('does not repeat old announcements when the page opens late', () => {
    const clock = fakeClock(END - 30_000);
    const heard = [];
    startReservationTimer({ endsAt: END, onAnnounce: (s) => heard.push(s), ...clock });
    expect(heard).toEqual([30]); // one announcement, not three
    clock.advance(30);
    expect(heard).toEqual([30, 0]);
  });
});

// END OF FILE
