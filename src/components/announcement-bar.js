/**
 * Announcement bar (PART 5.1 additions): optional message above the navbar, controlled from admin.
 *
 * Data comes from contentService.getAnnouncements(). Accepted row fields (extra fields are ignored):
 *   id, message (or text), link_url, link_label, dismissible (default true).
 * The first usable row is shown. Text is inserted with textContent only; link_url must be http(s) or a relative path.
 * A dismissed bar stays hidden for the rest of the browser session (sessionStorage, guarded).
 */

const DISMISS_PREFIX = 'sf:announce-dismissed:';

function safeLink(url) {
  if (typeof url !== 'string') return null;
  const value = url.trim();
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/** Picks the first row that has some message text. Returns a clean object or null. */
export function pickAnnouncement(rows) {
  const list = Array.isArray(rows) ? rows : rows ? [rows] : [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const message = String(row.message ?? row.text ?? '').trim();
    if (!message) continue;
    return {
      id: row.id === null || row.id === undefined ? message.slice(0, 40) : String(row.id),
      message,
      linkUrl: safeLink(row.link_url),
      linkLabel: typeof row.link_label === 'string' && row.link_label.trim() ? row.link_label.trim() : 'Learn more',
      dismissible: row.dismissible !== false,
    };
  }
  return null;
}

function wasDismissed(id) {
  try {
    return window.sessionStorage.getItem(DISMISS_PREFIX + id) === '1';
  } catch {
    return false;
  }
}

function rememberDismissed(id) {
  try {
    window.sessionStorage.setItem(DISMISS_PREFIX + id, '1');
  } catch {
    /* storage blocked: the bar just comes back on the next page, which is fine */
  }
}

/**
 * @param {object[]|object|null} rows
 * @returns {HTMLElement|null} null when there is nothing to show or it was dismissed
 */
export function renderAnnouncementBar(rows) {
  const item = pickAnnouncement(rows);
  if (!item || wasDismissed(item.id)) return null;

  const bar = document.createElement('div');
  bar.className = 'c-announce';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Announcement');

  const text = document.createElement('p');
  text.className = 'c-announce__text';
  text.textContent = item.message;
  if (item.linkUrl) {
    text.append(' ');
    const link = document.createElement('a');
    link.className = 'c-announce__link';
    link.href = item.linkUrl;
    link.textContent = item.linkLabel;
    text.appendChild(link);
  }
  bar.appendChild(text);

  if (item.dismissible) {
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'c-announce__close';
    close.setAttribute('aria-label', 'Dismiss announcement');
    close.textContent = '\u00d7';
    close.addEventListener('click', () => {
      rememberDismissed(item.id);
      bar.remove();
    });
    bar.appendChild(close);
  }
  return bar;
}

/**
 * Puts the bar at the start of the page, in normal flow above the navbar header.
 * Uses `[data-mount="announcement"]` if the page has it, otherwise goes right before `[data-mount="navbar"]`.
 * Does nothing (and returns null) when there is no message.
 */
export function mountAnnouncementBar(rows, { mount } = {}) {
  const bar = renderAnnouncementBar(rows);
  if (!bar) return null;
  const target = mount || document.querySelector('[data-mount="announcement"]');
  if (target) {
    target.replaceChildren(bar);
    return bar;
  }
  const header = document.querySelector('[data-mount="navbar"]');
  if (header && header.parentNode) {
    header.parentNode.insertBefore(bar, header);
    return bar;
  }
  return null;
}

// END OF FILE
