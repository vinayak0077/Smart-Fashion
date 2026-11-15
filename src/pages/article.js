/**
 * Article page entry (PLAN_P3 031): /articles/:slug. Cover, text, share button, "Shop this story", more stories.
 * The text arrives as safe HTML from contentService.getArticleBySlug (Markdown rendered and cleaned by the service)
 * and is put on the page with setSafeHTML. Unknown or unpublished slug -> friendly "not found" state.
 * Layout classes (.c-article*) live in articles.css.
 *
 * ASSUMED (not in the data I have seen; DECISIONS_LOG P3-29): article.products = a list of product cards
 * (slug, name, image_url, price_minor...) for "Shop this story". Without it that section is left out.
 */
import { productCard, setWished } from '../components/product-card.js';
import { createShareLinks } from '../components/share-links.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { initPage } from '../core/bootstrap.js';
import { h, replaceContent, setSafeHTML } from '../core/dom.js';
import { isAppError } from '../core/errors.js';
import { buildPath, getPathParam } from '../core/router.js';
import { contentService } from '../services/content-service.js';
import { wishlistService } from '../services/wishlist-service.js';
import { articleCard } from './lib/article-card.js';

const LABELS = Object.freeze({ NEW: 'New', TRENDING: 'Trending', EDITORS_PICK: "Editor's pick" });
const COVER_WIDTH = 1600;
const COVER_HEIGHT = 900;
const MORE_STORIES = 3;

const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

function section(className, titleId, title, body) {
  return h('section', { class: className, 'aria-labelledby': titleId }, [h('h2', { class: 'c-article__section-title', id: titleId }, title), body]);
}

function shopSection(products) {
  const cards = products
    .filter((p) => p && p.slug && p.name)
    .map((product) =>
      h('div', { class: 'c-article__shop-item' }, [
        productCard(product, {
          wished: wishlistService.has(product.id),
          onWishlistToggle: async (item, button) => {
            try {
              setWished(button, item, await wishlistService.toggle(item.id));
            } catch (error) {
              toast.fromError(error);
            }
          },
        }),
      ]),
    );
  return cards.length ? section('c-article__shop', 'article-shop-title', 'Shop this story', h('div', { class: 'c-article__shop-grid' }, cards)) : null;
}

function drawArticle(root, article) {
  document.title = `${article.title} - Smart Fashion`;
  const published = Date.parse(article.published_at);
  const label = LABELS[article.label];

  const body = h('div', { class: 'c-article__body' });
  setSafeHTML(body, article.body_html);

  const share = createShareLinks({ title: String(article.title), text: typeof article.excerpt === 'string' ? article.excerpt : '' });

  const header = h('header', { class: 'c-article__header' }, [
    label ? h('span', { class: 'c-article__label' }, label) : null,
    h('h1', { class: 'c-article__title' }, String(article.title)),
    typeof article.excerpt === 'string' && article.excerpt.trim() ? h('p', { class: 'c-article__excerpt' }, article.excerpt.trim()) : null,
    h('div', { class: 'c-article__meta' }, [
      Number.isNaN(published) ? null : h('time', { dateTime: new Date(published).toISOString() }, dateFormat.format(new Date(published))),
      share.el,
    ]),
  ]);

  const cover = article.image_url
    ? h('figure', { class: 'c-article__cover' }, [
        h('img', {
          class: 'c-article__cover-image',
          src: article.image_url,
          alt: typeof article.image_alt === 'string' ? article.image_alt : '',
          width: COVER_WIDTH,
          height: COVER_HEIGHT,
          fetchpriority: 'high',
          decoding: 'async',
        }),
      ])
    : null;

  const moreHolder = h('div', { class: 'c-article__more-holder' });
  replaceContent(root, breadcrumbs(article.title), header, cover, body, shopSection(Array.isArray(article.products) ? article.products : []), moreHolder);

  // "More stories" loads after the page is drawn; if it fails the section stays out.
  contentService
    .getArticles({ page: 1 })
    .then((result) => {
      const others = (Array.isArray(result?.items) ? result.items : [])
        .filter((a) => a && a.slug && a.title && a.slug !== article.slug)
        .slice(0, MORE_STORIES);
      if (others.length) {
        moreHolder.append(section('c-article__related', 'article-more-title', 'More stories', h('div', { class: 'c-articles__grid' }, others.map(articleCard))));
      }
    })
    .catch(() => {});
}

function breadcrumbs(title) {
  const link = (href, text) => h('li', { class: 'c-crumbs__item' }, [h('a', { class: 'c-crumbs__link', href }, text)]);
  return h('nav', { class: 'c-crumbs', 'aria-label': 'Breadcrumb' }, [
    h('ol', { class: 'c-crumbs__list' }, [
      link(buildPath('home'), 'Home'),
      link(buildPath('articles'), 'Stories'),
      h('li', { class: 'c-crumbs__item', 'aria-current': 'page' }, String(title)),
    ]),
  ]);
}

function showNotFound(root) {
  document.title = 'Story not found - Smart Fashion';
  replaceContent(
    root,
    emptyState({
      title: 'Story not found',
      message: 'This story may have been removed, or the link may be wrong.',
      action: { label: 'Read all stories', href: buildPath('articles') },
    }),
  );
}

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('article-root');
  if (!root) return;
  const slug = getPathParam('slug') ?? '';

  async function load() {
    replaceContent(root, skeleton({ kind: 'text', lines: 6, label: 'Loading story' }));
    let article;
    try {
      article = await contentService.getArticleBySlug(slug);
    } catch (error) {
      if (isAppError(error) && error.code === 'NOT_FOUND') return showNotFound(root);
      replaceContent(root, errorState({ error, title: 'This story could not be loaded', onRetry: load }));
      return;
    }
    if (!article || !article.title) return showNotFound(root);
    drawArticle(root, article);
  }

  await load();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'article') {
  start();
}

// END OF FILE
