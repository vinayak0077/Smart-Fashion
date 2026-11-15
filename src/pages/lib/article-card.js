// @path: src/pages/lib/article-card.js
/**
 * article-card.js (PLAN_P3 038, added): one story card, shared by the articles index (articles.js) and
 * "More stories" on the article page (article.js). Text is set as text, never as HTML. Styles: articles.css.
 * Input: an article summary (slug, title, excerpt, image_url, image_alt, label, published_at).
 */
import { h } from '../../core/dom.js';
import { buildUrl } from '../../core/router.js';

const LABELS = Object.freeze({ NEW: 'New', TRENDING: 'Trending', EDITORS_PICK: "Editor's pick" });
const IMAGE_WIDTH = 800; // 4:5 box, so the page does not jump while pictures load
const IMAGE_HEIGHT = 1000;

const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function formatDate(value) {
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : { iso: new Date(t).toISOString(), text: dateFormat.format(new Date(t)) };
}

/** @returns {HTMLElement} */
export function articleCard(article) {
  const date = formatDate(article.published_at);
  const label = LABELS[article.label];
  return h('article', { class: 'c-articles__card' }, [
    h('a', { class: 'c-articles__link', href: buildUrl('article', { slug: article.slug }) }, [
      h(
        'figure',
        { class: ['c-articles__figure', !article.image_url && 'c-articles__figure--empty'] },
        article.image_url
          ? [
              h('img', {
                class: 'c-articles__image',
                src: article.image_url,
                alt: typeof article.image_alt === 'string' ? article.image_alt : '',
                width: IMAGE_WIDTH,
                height: IMAGE_HEIGHT,
                loading: 'lazy',
                decoding: 'async',
              }),
            ]
          : [],
      ),
      h('div', { class: 'c-articles__body' }, [
        label ? h('span', { class: 'c-articles__label' }, label) : null,
        h('h2', { class: 'c-articles__card-title' }, String(article.title ?? '')),
        typeof article.excerpt === 'string' && article.excerpt.trim() ? h('p', { class: 'c-articles__excerpt' }, article.excerpt.trim()) : null,
        date ? h('time', { class: 'c-articles__date', dateTime: date.iso }, date.text) : null,
      ]),
    ]),
  ]);
}

// END OF FILE
