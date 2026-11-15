/**
 * scoped-listing-page.js (PLAN_P3 036, added): shared start-up for /category/:slug and /collections/:slug.
 * Looks the category or collection up by the slug in the URL, draws breadcrumbs + heading (+ image, description),
 * then hands the scope to createListing(). Unknown slug -> "not found" state; other errors -> "Try again".
 * Expected page markup: #listing-head, #listing-layout (hidden), #listing-sidebar, #listing-root.
 */
import { matchRoute } from '../../../routes.config.js';
import { emptyState, errorState, skeleton } from '../../components/states.js';
import { toast } from '../../components/toast.js';
import { initPage } from '../../core/bootstrap.js';
import { h, replaceContent } from '../../core/dom.js';
import { isAppError } from '../../core/errors.js';
import { buildPath } from '../../core/router.js';
import { createListing } from './listing.js';

const IMAGE_WIDTH = 1600; // 8:3 banner, matches aspect-ratio in listing.css (stops the page jumping while it loads)
const IMAGE_HEIGHT = 600;

function breadcrumbs(name) {
  const link = (href, text) => h('li', { class: 'c-crumbs__item' }, [h('a', { class: 'c-crumbs__link', href }, text)]);
  return h('nav', { class: 'c-crumbs', 'aria-label': 'Breadcrumb' }, [
    h('ol', { class: 'c-crumbs__list' }, [
      link(buildPath('home'), 'Home'),
      link(buildPath('shop'), 'Shop'),
      h('li', { class: 'c-crumbs__item', 'aria-current': 'page' }, name),
    ]),
  ]);
}

function heading(entity) {
  return h('header', { class: 'c-listing-head' }, [
    breadcrumbs(entity.name),
    entity.image_url
      ? h('figure', { class: 'c-listing-head__media' }, [
          h('img', { class: 'c-listing-head__image', src: entity.image_url, alt: '', width: IMAGE_WIDTH, height: IMAGE_HEIGHT, decoding: 'async' }),
        ])
      : null,
    h('h1', { class: 'c-listing-head__title' }, entity.name),
    entity.description ? h('p', { class: 'c-listing-head__description' }, entity.description) : null,
  ]);
}

/**
 * @param {{ scopeKey: 'category'|'collection', loadEntity: (slug: string) => Promise<object|null>,
 *           notFoundTitle: string, notFoundMessage: string, failTitle: string }} config
 */
export async function startScopedPage({ scopeKey, loadEntity, notFoundTitle, notFoundMessage, failTitle }) {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const head = document.getElementById('listing-head');
  const layout = document.getElementById('listing-layout');
  const sidebar = document.getElementById('listing-sidebar');
  const root = document.getElementById('listing-root');
  if (!head || !layout || !sidebar || !root) return;

  const slug = matchRoute(window.location.pathname)?.params?.slug ?? '';
  let listing = null;

  function showNotFound() {
    document.title = `${notFoundTitle} - Smart Fashion`;
    layout.hidden = true;
    replaceContent(head, [
      h('div', { class: 'c-listing-head' }, [
        emptyState({ title: notFoundTitle, message: notFoundMessage, action: { label: 'Browse the shop', href: buildPath('shop') } }),
      ]),
    ]);
  }

  async function load() {
    listing?.destroy();
    listing = null;
    layout.hidden = true;
    replaceContent(head, skeleton({ kind: 'text', lines: 2, label: 'Loading' }));
    let entity;
    try {
      entity = await loadEntity(slug);
    } catch (error) {
      if (isAppError(error) && error.code === 'NOT_FOUND') return showNotFound();
      replaceContent(head, errorState({ error, title: failTitle, onRetry: load }));
      return;
    }
    if (!entity || !entity.name) return showNotFound();
    document.title = `${entity.name} - Smart Fashion`;
    replaceContent(head, heading(entity));
    layout.hidden = false;
    listing = createListing({ root, sidebar, scope: { [scopeKey]: entity.slug || slug } });
  }

  await load();
}

// END OF FILE
