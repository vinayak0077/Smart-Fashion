/**
 * Page not found (PLAN_P3 032, PART 5 not-found).
 * Friendly message, a search box (plain GET form to /search) and links to the top categories.
 * Categories come from categoryService; if they cannot load, the links are simply left out.
 * Styles: src/styles/pages/not-found.css (plan item 039, added).
 */
import { h, replaceContent } from '../core/dom.js';
import { initPage } from '../core/bootstrap.js';
import { categoryService } from '../services/category-service.js';

const MAX_CATEGORIES = 8;

function searchForm() {
  return h('form', { class: 'c-notfound__search', action: '/search', method: 'get', role: 'search' }, [
    h('input', {
      class: 'c-notfound__input',
      type: 'search',
      name: 'q',
      placeholder: 'Search Smart Fashion',
      'aria-label': 'Search Smart Fashion',
      autocomplete: 'off',
      maxlength: '100',
      required: 'required',
    }),
    h('button', { class: 'c-button c-button--primary c-notfound__submit', type: 'submit' }, 'Search'),
  ]);
}

function categoryLinks(categories) {
  const top = categories
    .filter((c) => c && c.slug && c.name && !c.parent_id)
    .slice(0, MAX_CATEGORIES);
  if (top.length === 0) return null;
  return h('nav', { class: 'c-notfound__categories', 'aria-label': 'Shop by category' }, [
    h('h2', { class: 'c-notfound__subtitle' }, 'Or shop by category'),
    h(
      'ul',
      { class: 'c-notfound__list' },
      top.map((c) =>
        h('li', { class: 'c-notfound__item' }, [
          h('a', { class: 'c-notfound__link', href: `/category/${encodeURIComponent(c.slug)}` }, String(c.name)),
        ]),
      ),
    ),
  ]);
}

async function loadCategories() {
  try {
    const list = await categoryService.listCategories();
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // the links are optional
  }
}

async function start() {
  const state = await initPage();
  if (!state) return; // setup screen is showing

  const main = document.getElementById('main');
  if (!main) return;

  const page = h('section', { class: 'c-notfound' }, [
    h('p', { class: 'c-notfound__code', 'aria-hidden': 'true' }, '404'),
    h('h1', { class: 'c-notfound__title' }, 'Page not found'),
    h('p', { class: 'c-notfound__text' }, 'The page you are looking for has moved or does not exist. Try a search, or go back to the shop.'),
    searchForm(),
    h('p', { class: 'c-notfound__actions' }, [
      h('a', { class: 'c-button c-button--secondary', href: '/' }, 'Back to home'),
      h('a', { class: 'c-button c-button--secondary', href: '/shop' }, 'Shop all'),
    ]),
  ]);
  replaceContent(main, page);

  const links = categoryLinks(await loadCategories());
  if (links) page.append(links);
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'not-found') {
  start();
}

// END OF FILE
