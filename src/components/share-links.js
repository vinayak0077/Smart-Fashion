/**
 * share-links.js (PLAN_P3 029): "Share" for articles (and anything else with a link).
 *  - Phones and some desktops: the Web Share API opens the device's own share sheet.
 *  - Everywhere else: "Copy link" copies the address to the clipboard.
 *  - If the clipboard is blocked: a read-only box with the link appears, already selected, so it can be copied by hand.
 * Only this site's own pages are shared (the link is checked), so a bad value can never share another address.
 * No data code and no icons. Styles (.c-share*) are added in articles.css (plan item 030).
 */
import { announce } from '../core/a11y.js';
import { h } from '../core/dom.js';
import { toast } from './toast.js';

/** Same-site http(s) address without #hash, or the current page when the given one is missing or not allowed. */
function safeShareUrl(url) {
  try {
    const target = new URL(url || window.location.href, window.location.href);
    if ((target.protocol !== 'https:' && target.protocol !== 'http:') || target.origin !== window.location.origin) {
      return window.location.href.split('#')[0];
    }
    target.hash = '';
    return target.href;
  } catch {
    return window.location.href.split('#')[0];
  }
}

/**
 * @param {{ title?: string, text?: string, url?: string, label?: string }} [options]
 * @returns {{ el: HTMLElement }}
 */
export function createShareLinks({ title = '', text = '', url, label = 'Share' } = {}) {
  const link = safeShareUrl(url);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const manualInput = h('input', { class: 'c-share__input', type: 'text', readonly: true, value: link, 'aria-label': 'Link to copy' });
  const manual = h('div', { class: 'c-share__manual', hidden: true }, [manualInput]);
  const button = h('button', { type: 'button', class: 'c-share__button' }, canShare ? label : 'Copy link');

  function showManual() {
    manual.hidden = false;
    manualInput.focus();
    manualInput.select();
    announce('The link is selected. Press Control and C, or long-press, to copy it.');
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied');
    } catch {
      showManual();
    }
  }

  async function share() {
    try {
      await navigator.share({ title, text, url: link });
    } catch (error) {
      if (error?.name === 'AbortError') return; // the person closed the share sheet
      await copy(); // sharing failed for another reason: fall back to copying
    }
  }

  button.addEventListener('click', () => (canShare ? share() : copy()));

  const el = h('div', { class: 'c-share' }, [button, manual]);
  return { el };
}

// END OF FILE
