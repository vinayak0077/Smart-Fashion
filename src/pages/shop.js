/**
 * Shop page entry (PLAN_P3 015): /shop shows every product with filters, sort and "load more".
 * All the work is done by src/pages/lib/listing.js; this file only starts the page and picks the scope
 * (no scope = the whole catalog). Layout classes live in src/styles/pages/listing.css (item 019).
 */
import { initPage } from '../core/bootstrap.js';
import { toast } from '../components/toast.js';
import { createListing } from './lib/listing.js';

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('listing-root');
  const sidebar = document.getElementById('listing-sidebar');
  if (!root || !sidebar) return;
  createListing({ root, sidebar });
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'shop') {
  start();
}

// END OF FILE
