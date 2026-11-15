// @path: src/pages/product.js
/**
 * Product page entry (PLAN_P3 027): /products/:slug (brief 5.2, D04). "Write a review" opens the review form (PLAN_P6 039).
 * One template for every product. Loads the product by the slug in the URL, then wires:
 *   gallery (037) + buy box (023) + lightbox (022) + size guide (024) + other-colour swatches
 *   + details + shipping/returns text + FAQs (025) + reviews (026, read-only) + related products.
 * The colour lives in ?color= (changed without a reload; Back/Forward follow it).
 * Unknown or archived slug -> friendly "not found" state. Layout classes live in product.css (plan item 028).
 *
 * ASSUMED (not seen by me; see DECISIONS_LOG P3-24..P3-27 at 034):
 *   product.size_guide, product.faqs (array of { question, answer }), product.material / fabric / fit / care (text),
 *   reviewService.listForProduct returns { items, page, pageCount } (a plain array also works),
 *   public settings keys `product_shipping_info_md` and `product_returns_info_md` (Markdown, optional).
 */
import { createBuyBox } from '../components/buy-box.js';
import { createFaqAccordion } from '../components/faq-accordion.js';
import { productCard, setWished } from '../components/product-card.js';
import { openModal } from '../components/modal.js';
import { createReviewForm } from '../components/review-form.js';
import { createReviewsSection } from '../components/reviews-section.js';
import { hasSizeGuide, openSizeGuide } from '../components/size-guide.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { toast } from '../components/toast.js';
import { initPage } from '../core/bootstrap.js';
import { h, replaceContent, setSafeHTML } from '../core/dom.js';
import { isAppError } from '../core/errors.js';
import { buildPath, buildUrl, getPathParam, setQuery } from '../core/router.js';
import { cartService } from '../services/cart-service.js';
import { contentService } from '../services/content-service.js';
import { productService, renderMarkdown } from '../services/product-service.js';
import { reviewService } from '../services/review-service.js';
import { wishlistService } from '../services/wishlist-service.js';
import { createGallery } from './lib/product-gallery.js';
import { galleryColor, getColors, imagesForColor, parseColorParam } from './lib/variant-select.js';

const SHIPPING_KEY = 'product_shipping_info_md';
const RETURNS_KEY = 'product_returns_info_md';

let cleanup = null; // removes the listeners of the page that is currently drawn

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function breadcrumbs(name) {
  const link = (href, label) => h('li', { class: 'c-crumbs__item' }, [h('a', { class: 'c-crumbs__link', href }, label)]);
  return h('nav', { class: 'c-crumbs', 'aria-label': 'Breadcrumb' }, [
    h('ol', { class: 'c-crumbs__list' }, [
      link(buildPath('home'), 'Home'),
      link(buildPath('shop'), 'Shop'),
      h('li', { class: 'c-crumbs__item', 'aria-current': 'page' }, name),
    ]),
  ]);
}

/** Pictures for one colour, with the large sizes kept (imagesForColor only returns url and alt). */
function galleryImages(product, color) {
  const byUrl = new Map((product.images ?? []).map((image) => [image.url, image]));
  return imagesForColor(product, color).map((image) => ({ ...(byUrl.get(image.url) ?? {}), url: image.url, alt: image.alt }));
}

function section(className, titleId, title, body) {
  return h('section', { class: `c-product__section ${className}`, 'aria-labelledby': titleId }, [
    h('h2', { class: 'c-product__section-title', id: titleId }, title),
    body,
  ]);
}

function detailsSection(product) {
  const children = [];
  if (text(product.description_html)) {
    const description = h('div', { class: 'c-product__description' });
    setSafeHTML(description, product.description_html);
    children.push(description);
  }
  const rows = [
    ['Material', text(product.material)],
    ['Fabric', text(product.fabric)],
    ['Fit', text(product.fit)],
    ['Care', text(product.care)],
  ].filter(([, value]) => value);
  if (rows.length) {
    children.push(
      h(
        'dl',
        { class: 'c-product__specs' },
        rows.flatMap(([label, value]) => [h('dt', { class: 'c-product__spec-label' }, label), h('dd', { class: 'c-product__spec-value' }, value)]),
      ),
    );
  }
  return children.length ? section('c-product__details', 'product-details-title', 'Product details', h('div', {}, children)) : null;
}

function policyBlock(title, html) {
  const body = h('div', { class: 'c-product__policy-body' });
  setSafeHTML(body, html);
  return h('div', { class: 'c-product__policy' }, [h('h3', { class: 'c-product__policy-title' }, title), body]);
}

function colorSwatches(product, onPick) {
  const colors = getColors(product.variants ?? []);
  if (colors.length < 2) return { el: null, mark() {} };
  const buttons = new Map();
  const list = h('ul', { class: 'c-product__color-list' });
  for (const color of colors) {
    const button = h('button', { type: 'button', class: 'c-product__color', 'aria-pressed': 'false' }, [
      color.image_url
        ? h('img', { class: 'c-product__color-image', src: color.image_url, alt: '', width: 96, height: 120, loading: 'lazy', decoding: 'async' })
        : h('span', { class: 'c-product__color-chip', style: color.swatch_hex ? { backgroundColor: color.swatch_hex } : {} }),
      h('span', { class: 'c-product__color-name' }, color.name),
    ]);
    button.addEventListener('click', () => onPick(color.slug));
    buttons.set(color.slug, button);
    list.append(h('li', { class: 'c-product__color-item' }, [button]));
  }
  return {
    el: section('c-product__colors', 'product-colors-title', 'Other colours', list),
    mark(slug) {
      for (const [key, button] of buttons) button.setAttribute('aria-pressed', key === slug ? 'true' : 'false');
    },
  };
}

function relatedSection(items) {
  const cards = h(
    'div',
    { class: 'c-related__grid' },
    items.map((item) =>
      h('div', { class: 'c-related__item' }, [
        productCard(item, {
          wished: wishlistService.has(item.id),
          onWishlistToggle: async (product, button) => {
            try {
              setWished(button, product, await wishlistService.toggle(product.id));
            } catch (error) {
              toast.fromError(error);
            }
          },
        }),
      ]),
    ),
  );
  return section('c-product__related', 'product-related-title', 'You may also like', cards);
}

function reviewPage(result, page) {
  const items = Array.isArray(result) ? result : Array.isArray(result?.items) ? result.items : [];
  const hasMore = !Array.isArray(result) && Number.isInteger(result?.pageCount) && page < result.pageCount;
  return { items, hasMore };
}

function drawProduct(root, product) {
  const variants = product.variants ?? [];
  document.title = `${product.name} - Smart Fashion`;

  let gallery = null;
  let swatches = { el: null, mark() {} };
  let lastGalleryColor = null;

  // ---- buy box (colour, size, stock, cart, wishlist, Buy Now, size guide) ----
  const buyBox = createBuyBox({
    product,
    availability: null, // stock is loaded just below; the buy box keeps Add to cart off until then
    search: window.location.search,
    cart: cartService,
    wishlist: wishlistService,
    getAvailability: (ids) => productService.getAvailability(ids),
    onColorChange: (slug) => setQuery({ color: slug }),
    onSelectionChange: (selection) => {
      const color = galleryColor(variants, selection);
      if (color !== lastGalleryColor) {
        lastGalleryColor = color;
        gallery?.setImages(galleryImages(product, color));
      }
      swatches.mark(selection.color);
    },
    onBuyNow: (variantId, quantity) => {
      window.location.assign(buildUrl('checkout', {}, { buy_now: `${variantId}:${quantity}` })); // D11: never touches the cart
    },
    onSizeGuide: hasSizeGuide(product.size_guide) ? () => openSizeGuide(product.size_guide) : undefined,
  });

  const selection = buyBox.getSelection();
  lastGalleryColor = galleryColor(variants, selection);
  gallery = createGallery({ images: galleryImages(product, lastGalleryColor), name: product.name });
  swatches = colorSwatches(product, (slug) => {
    buyBox.setColor(slug);
    setQuery({ color: slug });
  });
  swatches.mark(selection.color);

  // Back / Forward: follow ?color=
  const onPop = () => {
    const slug = parseColorParam(window.location.search);
    if (slug && slug !== buyBox.getSelection().color) buyBox.setColor(slug);
  };
  window.addEventListener('popstate', onPop);
  cleanup = () => window.removeEventListener('popstate', onPop);

  // ---- page parts ----
  const policies = h('div', { class: 'c-product__policies' });
  const reviewsHolder = h('div', { class: 'c-product__reviews' }, [skeleton({ kind: 'text', lines: 3, label: 'Loading reviews' })]);
  const relatedHolder = h('div', { class: 'c-product__related-holder' });
  const faq = createFaqAccordion(product.faqs, { heading: 'Frequently asked questions' });

  replaceContent(
    root,
    breadcrumbs(product.name),
    h('div', { class: 'c-product' }, [h('div', { class: 'c-product__gallery' }, [gallery.el]), h('div', { class: 'c-product__buy' }, [buyBox.el])]),
    swatches.el,
    detailsSection(product),
    policies,
    faq.el,
    reviewsHolder,
    relatedHolder,
  );

  // ---- parts that load after the page is drawn; each fails on its own ----
  const variantIds = variants.map((v) => v.id).filter(Boolean);
  productService
    .getAvailability(variantIds)
    .then((stock) => buyBox.setAvailability(stock))
    .catch(() => toast.warning('Could not check stock just now. Please reload the page before buying.'));

  contentService
    .getPublicSettings()
    .then((settings) => {
      const blocks = [
        [SHIPPING_KEY, 'Shipping'],
        [RETURNS_KEY, 'Returns and exchanges'],
      ]
        .map(([key, title]) => [title, renderMarkdown(text(settings?.[key]))])
        .filter(([, html]) => html)
        .map(([title, html]) => policyBlock(title, html));
      if (blocks.length) policies.append(section('c-product__shipping', 'product-shipping-title', 'Shipping and returns', h('div', {}, blocks)));
    })
    .catch(() => {}); // optional text: the page works without it

  async function loadReviews() {
    replaceContent(reviewsHolder, skeleton({ kind: 'text', lines: 3, label: 'Loading reviews' }));
    try {
      const [first, canWrite] = await Promise.all([
        reviewService.listForProduct(product.id, { page: 1 }),
        reviewService.canReview(product.id).catch(() => false),
      ]);
      let page = 1;
      const firstPage = reviewPage(first, page);
      const reviews = createReviewsSection({
        ratingAvg: product.rating_avg ?? null,
        ratingCount: product.rating_count ?? 0,
        reviews: firstPage.items,
        hasMore: firstPage.hasMore,
        loadMore: async () => {
          page += 1;
          return reviewPage(await reviewService.listForProduct(product.id, { page }), page);
        },
        canWrite,
        onWrite: () => {
          const modal = openModal({
            title: 'Write a review',
            size: 'md',
            content: createReviewForm({
              productId: product.id,
              productName: product.name,
              onDone: () => modal.close(),
              onCancel: () => modal.close(),
            }).el,
          });
        },
      });
      replaceContent(reviewsHolder, reviews.el);
    } catch (error) {
      replaceContent(reviewsHolder, errorState({ error, title: 'Reviews could not be loaded', onRetry: loadReviews }));
    }
  }
  loadReviews();

  productService
    .getRelated(product.id)
    .then((items) => {
      const others = (Array.isArray(items) ? items : []).filter((item) => item && item.id !== product.id && item.slug && item.name);
      if (others.length) relatedHolder.append(relatedSection(others));
    })
    .catch(() => {}); // optional section: stays hidden on a problem
}

function showNotFound(root) {
  document.title = 'Product not found - Smart Fashion';
  replaceContent(
    root,
    emptyState({
      title: 'Product not found',
      message: 'This product may have been removed, or the link may be wrong.',
      action: { label: 'Browse the shop', href: buildPath('shop') },
    }),
  );
}

async function start() {
  const state = await initPage();
  if (!state) return; // the setup screen is showing
  if (state.problems.length) toast.warning('Some of your saved cart or wishlist could not be loaded.');

  const root = document.getElementById('product-root');
  if (!root) return;
  const slug = getPathParam('slug') ?? '';

  async function load() {
    cleanup?.();
    cleanup = null;
    replaceContent(root, skeleton({ kind: 'block', label: 'Loading product' }));
    let product;
    try {
      product = await productService.getProductBySlug(slug);
    } catch (error) {
      if (isAppError(error) && error.code === 'NOT_FOUND') return showNotFound(root);
      replaceContent(root, errorState({ error, title: 'This product could not be loaded', onRetry: load }));
      return;
    }
    drawProduct(root, product);
  }

  await load();
}

if (typeof document !== 'undefined' && document.body && document.body.dataset.page === 'product') {
  start();
}

// END OF FILE
