/**
 * Home page entry (PLAN_P3 006, PART 5.1). Replaces src/pages/placeholder.js for index.html.
 *
 * Flow: initPage() -> (in parallel) load homepage_sections and the announcement -> draw the sections in order
 * -> tell the navbar when a hero is present (transparent over the hero, solid after).
 * Every piece of content comes from the backend through contentService / productService. If sections cannot be
 * loaded, an error state with "Try again" is shown; if there are none, an empty state. Nothing is hardcoded.
 */
import { mountAnnouncementBar } from '../components/announcement-bar.js';
import { mountNavbar } from '../components/navbar.js';
import { renderHomeSections } from '../components/home-sections.js';
import { setWished } from '../components/product-card.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { h, replaceContent } from '../core/dom.js';
import { initPage } from '../core/bootstrap.js';
import { authService } from '../services/auth-service.js';
import { cartService } from '../services/cart-service.js';
import { contentService } from '../services/content-service.js';
import { productService } from '../services/product-service.js';
import { wishlistService } from '../services/wishlist-service.js';

/** Heart button on a product card: toggles the wishlist, then syncs the button from the service. */
async function onWishlistToggle(product, button) {
  button.disabled = true;
  try {
    await wishlistService.toggle(product.id);
    setWished(button, product, wishlistService.has(product.id));
  } catch (error) {
    toast.fromError(error);
  } finally {
    button.disabled = false;
  }
}

function sectionDeps() {
  return {
    contentService,
    productService,
    isWished: (productId) => wishlistService.has(productId),
    onWishlistToggle,
  };
}

/** The hero spans the full width; every other section sits in the normal page container. */
function place(element) {
  if (element.matches('[data-hero]')) return element;
  return h('div', { class: 'l-container l-home-block' }, [element]);
}

/** The navbar is first drawn before any content exists, so it is told again once a hero is on the page. */
function tellNavbarAboutHero() {
  mountNavbar({
    hero: true,
    auth: 'ready',
    session: authService.getSession(),
    cartCount: cartService.count(),
    wishlistCount: wishlistService.count(),
  });
}

async function loadAnnouncement() {
  try {
    mountAnnouncementBar(await contentService.getAnnouncements());
  } catch {
    /* the bar is optional: no message, no bar */
  }
}

async function draw(main) {
  replaceContent(main, skeleton({ kind: 'block', label: 'Loading the home page' }));

  let rows;
  try {
    rows = await contentService.getHomepageSections();
  } catch (error) {
    replaceContent(main, errorState({ error, title: 'The home page could not load', onRetry: () => draw(main) }));
    return;
  }

  const { elements, problems } = await renderHomeSections(rows, sectionDeps());
  for (const problem of problems) console.warn(`Home section skipped, ${problem}`);

  if (elements.length === 0) {
    replaceContent(
      main,
      h('div', { class: 'l-container l-home-block' }, [
        emptyState({
          title: 'Nothing to show yet',
          message: 'The home page has no published sections. Please check back soon.',
        }),
      ]),
    );
    return;
  }

  replaceContent(main, elements.map(place));
  if (main.querySelector('[data-hero]')) tellNavbarAboutHero();
}

async function start() {
  const state = await initPage();
  if (!state) return; // setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const main = document.getElementById('main');
  if (!main) return;
  await Promise.all([loadAnnouncement(), draw(main)]);
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'home') {
  start();
}

// END OF FILE
