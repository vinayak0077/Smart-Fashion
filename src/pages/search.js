/**
 * Search page entry (PLAN_P3 018): /search?q=... Search mode has no sort and no filters (P3-22).
 * The searched text is only ever put on the page with textContent / value, so it can never run as HTML.
 */
import { emptyState } from '../components/states.js';
import { toast } from '../components/toast.js';
import { initPage } from '../core/bootstrap.js';
// import { h } from '../core/dom.js';
import { buildPath } from '../core/router.js';
import { parseListingState } from './lib/listing-state.js';
import { createListing } from './lib/listing.js';

const MIN_LENGTH = 2; // same minimum as productService.search

async function start() {
  const page = await initPage();
  if (!page) return; // the setup screen is showing
  if (page.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const form = document.getElementById('search-form');
  const input = document.getElementById('search-input');
  const echo = document.getElementById('search-echo');
  const root = document.getElementById('listing-root');
  if (!form || !input || !echo || !root) return;

  const { q } = parseListingState(window.location.search);
  input.value = q;
  document.title = q ? `Search: ${q} - Smart Fashion` : 'Search - Smart Fashion';
  echo.textContent = q.length >= MIN_LENGTH ? `Results for \u201C${q}\u201D` : '';

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim().replace(/\s+/g, ' ');
    if (text.length < MIN_LENGTH) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    window.location.assign(`${buildPath('search')}?q=${encodeURIComponent(text)}`);
  });

  createListing({
    root,
    mode: 'search',
    renderEmpty: ({ state }) =>
      state.q.length < MIN_LENGTH
        ? emptyState({ title: 'Search Smart Fashion', message: 'Type at least 2 letters to find products.' })
        : emptyState({
            title: 'No results found',
            message: 'Check the spelling or try a different word.',
            action: { label: 'Browse the shop', href: buildPath('shop') },
          }),
  });
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'search') {
  start();
}

// END OF FILE
