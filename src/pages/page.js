// @path: src/pages/page.js
/**
 * page.js (PLAN_P6 037): the content page template, /pages/<slug> (About, Shipping, Returns, Privacy, Terms ...).
 * The text comes as safe HTML from contentService.getPage (Markdown rendered and cleaned by the service, D14) and is put on the
 * page with setSafeHTML. A table of contents is built from the real ## and ### headings of the drawn page when there are at
 * least TOC_MIN_HEADINGS of them. Unknown or unpublished slug -> friendly "not found" state.
 * ASSUMED (DECISIONS_LOG P6-20): the page has title, body_html (from the service) and optionally updated_at, meta_title, meta_description.
 */
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { initPage } from '../core/bootstrap.js';
import { h, replaceContent, setSafeHTML } from '../core/dom.js';
import { isAppError } from '../core/errors.js';
import { buildPath, getPathParam } from '../core/router.js';
import { contentService } from '../services/content-service.js';
import { TOC_MIN_HEADINGS, lastUpdatedText, slugifyHeading } from './lib/content-toc.js';
import '../styles/pages/page.css';

/** Gives every ## / ### heading of the drawn text an id (kept if it already has one) and returns the list for the table of contents. */
function numberHeadings(body) {
  const used = new Set();
  const out = [];
  for (const el of body.querySelectorAll('h2, h3')) {
    const text = (el.textContent || '').trim();
    if (!text) continue;
    let id = el.id || slugifyHeading(text);
    let n = 1;
    const base = id;
    while (used.has(id)) {
      n += 1;
      id = `${base}-${n}`;
    }
    used.add(id);
    el.id = id;
    out.push({ level: el.tagName === 'H3' ? 3 : 2, text, id });
  }
  return out;
}

function tocNode(headings) {
  if (headings.length < TOC_MIN_HEADINGS) return null;
  return h('nav', { class: 'c-page__toc', 'aria-labelledby': 'sf-page-toc-title' }, [
    h('h2', { class: 'c-page__toc-title', id: 'sf-page-toc-title' }, 'On this page'),
    h(
      'ul',
      { class: 'c-page__toc-list' },
      headings.map((item) => h('li', { class: `c-page__toc-item c-page__toc-item--l${item.level}` }, [h('a', { href: `#${item.id}` }, item.text)])),
    ),
  ]);
}

function breadcrumbs(title) {
  return h('nav', { class: 'c-crumbs', 'aria-label': 'Breadcrumb' }, [
    h('ol', { class: 'c-crumbs__list' }, [
      h('li', { class: 'c-crumbs__item' }, [h('a', { class: 'c-crumbs__link', href: buildPath('home') }, 'Home')]),
      h('li', { class: 'c-crumbs__item', 'aria-current': 'page' }, String(title)),
    ]),
  ]);
}

function drawPage(root, page) {
  const title = String(page.title);
  document.title = typeof page.meta_title === 'string' && page.meta_title.trim() ? page.meta_title.trim() : `${title} - Smart Fashion`;
  if (typeof page.meta_description === 'string' && page.meta_description.trim()) {
    document.querySelector('meta[name="description"]')?.setAttribute('content', page.meta_description.trim());
  }

  const body = h('div', { class: 'c-page__body' });
  setSafeHTML(body, page.body_html);
  const headings = numberHeadings(body);
  const updated = lastUpdatedText(page.updated_at);

  replaceContent(
    root,
    h('article', { class: 'c-page' }, [
      breadcrumbs(title),
      h('header', { class: 'c-page__header' }, [h('h1', { class: 'c-page__title' }, title), updated ? h('p', { class: 'c-page__updated' }, updated) : null]),
      tocNode(headings),
      body,
    ]),
  );

  // A link such as /pages/returns#refunds must land on the heading, which only exists now.
  if (window.location.hash.length > 1) document.getElementById(decodeURIComponent(window.location.hash.slice(1)))?.scrollIntoView();
}

function showNotFound(root) {
  document.title = 'Page not found - Smart Fashion';
  replaceContent(
    root,
    emptyState({
      title: 'Page not found',
      message: 'This page may have been removed, or the link may be wrong.',
      action: { label: 'Go to the home page', href: buildPath('home') },
    }),
  );
}

async function start() {
  const state = await initPage();
  if (!state) return;
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('main');
  if (!root) return;
  const slug = getPathParam('slug') ?? '';

  async function load() {
    replaceContent(root, skeleton({ kind: 'text', lines: 8, label: 'Loading page' }));
    let page;
    try {
      page = await contentService.getPage(slug);
    } catch (error) {
      if (isAppError(error) && error.code === 'NOT_FOUND') return showNotFound(root);
      replaceContent(root, errorState({ error, title: 'This page could not be loaded', onRetry: load }));
      return;
    }
    if (!page || !page.title) return showNotFound(root);
    drawPage(root, page);
  }

  await load();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'page') {
  start();
}

// END OF FILE
