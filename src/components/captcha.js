/**
 * captcha.js (PLAN_P4 004): Cloudflare Turnstile widget (DECISIONS_LOG P0-10).
 * With no site key (VITE_CAPTCHA_SITE_KEY) nothing is drawn and getToken() returns undefined, so the server decides
 * (it skips the check until TURNSTILE_SECRET_KEY is set, P1-43). It never invents a token.
 * If a key IS set but the check cannot load or is not passed, getToken() returns null and the form must not submit.
 */
import { h } from '../core/dom.js';
import { getConfig } from '../config/index.js';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise = null;

function loadScript() {
  if (globalThis.turnstile) return Promise.resolve(globalThis.turnstile);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = SCRIPT_URL;
      tag.async = true;
      tag.defer = true;
      tag.addEventListener('load', () => (globalThis.turnstile ? resolve(globalThis.turnstile) : reject(new Error('no turnstile'))));
      tag.addEventListener('error', () => reject(new Error('script failed')));
      document.head.append(tag);
    }).catch((error) => {
      scriptPromise = null; // allow a retry on the next form
      throw error;
    });
  }
  return scriptPromise;
}

/**
 * @param {{ siteKey?: string }} [options] siteKey is for tests; normally it comes from the config
 * @returns {{ el: HTMLElement, enabled: boolean, getToken: () => string|null|undefined, reset: () => void, destroy: () => void }}
 *   getToken(): undefined = no CAPTCHA configured; null = configured but not passed yet; string = passed
 */
export function createCaptcha({ siteKey } = {}) {
  const key = siteKey ?? getConfig().captchaSiteKey;
  const el = h('div', { class: 'c-captcha' });
  if (!key) {
    el.hidden = true;
    return { el, enabled: false, getToken: () => undefined, reset() {}, destroy() {} };
  }

  let token = null;
  let widgetId = null;
  const box = h('div', { class: 'c-captcha__box' });
  const note = h('p', { class: 'c-captcha__note', role: 'status' }, 'Loading security check\u2026');
  el.append(note, box);

  loadScript()
    .then((turnstile) => {
      note.hidden = true;
      widgetId = turnstile.render(box, {
        sitekey: key,
        callback: (value) => {
          token = typeof value === 'string' && value ? value : null;
        },
        'expired-callback': () => {
          token = null;
        },
        'error-callback': () => {
          token = null;
          note.hidden = false;
          note.textContent = 'The security check had a problem. Reload the page and try again.';
        },
      });
    })
    .catch(() => {
      note.hidden = false;
      note.textContent = 'The security check could not load. Check your connection and reload the page.';
    });

  return {
    el,
    enabled: true,
    getToken: () => token,
    reset() {
      token = null;
      try {
        if (widgetId !== null) globalThis.turnstile.reset(widgetId);
      } catch {
        /* the widget is gone: nothing to reset */
      }
    },
    destroy() {
      try {
        if (widgetId !== null) globalThis.turnstile.remove(widgetId);
      } catch {
        /* ignore */
      }
      widgetId = null;
      token = null;
    },
  };
}

// END OF FILE
