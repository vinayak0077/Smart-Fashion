/**
 * Editorial feed, the "Exploring" section (PART 5.1 additions).
 *
 * Order: articles with featured_rank first (lower = earlier), then the rest by newest.
 * Layout stays balanced for 1, 2, 3 or 8 articles (4 to 7 show the first 4; more than 8 show 8):
 *   1 -> one wide card | 2 -> large + one | 3 -> large + two | 4 -> large + three | 8 -> large + three + four tiles
 * Data comes from contentService.getArticles (items: slug, title, excerpt, image_url, image_alt, label,
 * featured_rank, published_at). Nothing is hardcoded here. Text is inserted with textContent only.
 */

export const MAX_FEED_ITEMS = 8;

const LABELS = Object.freeze({ NEW: 'New', TRENDING: 'Trending', EDITORS_PICK: "Editor's pick" });

function time(value) {
  const t = Date.parse(value);
  return Number.isNaN(t) ? 0 : t;
}

/** featured_rank ascending first, then everything else newest first. Does not change the input array. */
export function orderArticles(items) {
  const list = Array.isArray(items) ? items.filter((a) => a && typeof a.slug === 'string' && a.slug) : [];
  const ranked = list.filter((a) => Number.isFinite(a.featured_rank));
  const rest = list.filter((a) => !Number.isFinite(a.featured_rank));
  ranked.sort((a, b) => a.featured_rank - b.featured_rank || time(b.published_at) - time(a.published_at));
  rest.sort((a, b) => time(b.published_at) - time(a.published_at));
  return [...ranked, ...rest];
}

/** How many cards to show so the grid has no gaps: 0-3 as is, 4-7 -> 4, 8 or more -> 8. */
export function visibleCount(n) {
  if (!Number.isInteger(n) || n <= 0) return 0;
  if (n <= 3) return n;
  return n < MAX_FEED_ITEMS ? 4 : MAX_FEED_ITEMS;
}

/** Roles per position: the first card is the lead, then up to three "row" cards, then tiles. */
export function cardRoles(count) {
  if (count === 1) return ['wide'];
  if (count === 2) return ['lead', 'tile'];
  return Array.from({ length: count }, (_, i) => (i === 0 ? 'lead' : i <= 3 ? 'row' : 'tile'));
}

function formatDate(value) {
  const t = Date.parse(value);
  if (Number.isNaN(t)) return null;
  try {
    return {
      iso: new Date(t).toISOString(),
      text: new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(t)),
    };
  } catch {
    return null;
  }
}

function buildCard(article, role) {
  const card = document.createElement('article');
  card.className = `c-feed__card c-feed__card--${role}`;

  const link = document.createElement('a');
  link.className = 'c-feed__link';
  link.href = `/articles/${encodeURIComponent(article.slug)}`;

  const figure = document.createElement('figure');
  figure.className = 'c-feed__figure';
  if (typeof article.image_url === 'string' && article.image_url) {
    const img = document.createElement('img');
    img.className = 'c-feed__image';
    img.src = article.image_url;
    img.alt = typeof article.image_alt === 'string' ? article.image_alt : '';
    img.width = role === 'row' ? 400 : role === 'tile' ? 800 : 1200;
    img.height = role === 'row' ? 400 : role === 'tile' ? 1000 : 1500;
    img.loading = 'lazy';
    img.decoding = 'async';
    figure.appendChild(img);
  } else {
    figure.classList.add('c-feed__figure--empty');
  }
  link.appendChild(figure);

  const body = document.createElement('div');
  body.className = 'c-feed__body';

  const labelText = LABELS[article.label];
  if (labelText) {
    const label = document.createElement('span');
    label.className = 'c-feed__label';
    label.textContent = labelText;
    body.appendChild(label);
  }

  const title = document.createElement('h3');
  title.className = 'c-feed__title';
  title.textContent = String(article.title ?? '');
  body.appendChild(title);

  if (typeof article.excerpt === 'string' && article.excerpt.trim()) {
    const p = document.createElement('p');
    p.className = 'c-feed__excerpt';
    p.textContent = article.excerpt.trim();
    body.appendChild(p);
  }

  const date = formatDate(article.published_at);
  if (date) {
    const t = document.createElement('time');
    t.className = 'c-feed__date';
    t.dateTime = date.iso;
    t.textContent = date.text;
    body.appendChild(t);
  }

  link.appendChild(body);
  card.appendChild(link);
  return card;
}

/**
 * @param {{ heading?: string, articles?: object[], viewAllUrl?: string }} [options]
 * @returns {HTMLElement|null} null when there is nothing to show (the section is simply left out)
 */
export function renderEditorialFeed({ heading = 'Exploring', articles = [], viewAllUrl = '/articles' } = {}) {
  const shown = orderArticles(articles).slice(0, visibleCount(orderArticles(articles).length));
  if (shown.length === 0) return null;

  const section = document.createElement('section');
  section.className = 'c-feed';
  const titleId = 'feed-heading';
  section.setAttribute('aria-labelledby', titleId);

  const head = document.createElement('div');
  head.className = 'c-feed__head';
  const h2 = document.createElement('h2');
  h2.className = 'c-feed__heading';
  h2.id = titleId;
  h2.textContent = typeof heading === 'string' && heading.trim() ? heading.trim() : 'Exploring';
  head.appendChild(h2);
  const all = document.createElement('a');
  all.className = 'c-feed__all';
  all.href = viewAllUrl;
  all.textContent = 'View all';
  head.appendChild(all);
  section.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'c-feed__grid';
  grid.dataset.count = String(shown.length);
  const roles = cardRoles(shown.length);
  shown.forEach((article, i) => grid.appendChild(buildCard(article, roles[i])));
  section.appendChild(grid);
  return section;
}

// END OF FILE
