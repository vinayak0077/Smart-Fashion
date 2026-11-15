/**
 * components-test.js (PLAN_P2 file 054): developer page that renders every shared component in every state.
 * It uses SAMPLE data made up in this file (clearly labelled, never shown on a real page). It makes no network
 * calls of its own. The navbar and footer try to load their menus from Supabase; if that is not set up yet they
 * show their own error state, which is also something to check here.
 */
import { h, replaceContent } from '../core/dom.js';
import { icon, ICON_NAMES } from '../components/icons.js';
import { breadcrumbs } from '../components/breadcrumbs.js';
import { price } from '../components/price.js';
import { productCard, setWished } from '../components/product-card.js';
import { createGallery } from '../components/gallery.js';
import { createSizeSelector } from '../components/size-selector.js';
import { createColorSelector } from '../components/color-selector.js';
import { createQuantityStepper } from '../components/quantity-stepper.js';
import { createLoadMore } from '../components/pagination.js';
import { emptyState, errorState, skeleton } from '../components/states.js';
import { createFormField } from '../components/form-field.js';
import { toast } from '../components/toast.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { createDrawer } from '../components/drawer.js';
import '../styles/pages/components-test.css';

/* ------------------------------------------------------------------ sample data (NOT real products) */

/**
 * Sample picture. h() refuses data: and blob: addresses (dom.js isSafeUrl) and the CSP blocks them, so every sample
 * uses the site's own favicon, a real file served by the project. The pictures are therefore all the same on purpose.
 */
function samplePicture() {
  return '/favicon.svg';
}

const SAMPLE_PRODUCTS = [
  { id: 'sample-1', slug: 'sample-plain', name: 'Sample: plain card', image_url: samplePicture(), price_minor: 129900, compare_at_minor: null, in_stock: true },
  { id: 'sample-2', slug: 'sample-sale', name: 'Sample: on sale with badges', image_url: samplePicture(), price_minor: 99900, compare_at_minor: 149900, badges: ['New', 'Sale'], in_stock: true, rating_avg: 4.6, rating_count: 18 },
  { id: 'sample-3', slug: 'sample-sold-out', name: 'Sample: sold out', image_url: samplePicture(), price_minor: 249950, compare_at_minor: null, in_stock: false },
  { id: 'sample-4', slug: 'sample-no-image', name: 'Sample: no image, one review', image_url: null, price_minor: 59900, compare_at_minor: null, in_stock: true, rating_avg: 5, rating_count: 1 },
  { id: 'sample-5', slug: 'sample-no-price', name: 'Sample: price missing', image_url: samplePicture(), price_minor: null, compare_at_minor: null, in_stock: true },
];

// lint:tokens forbids colour values in JS, so the colour selector below is shown without swatches.
const GALLERY_IMAGES = [
  { url: samplePicture(), alt: 'Sample image 1 of 3' },
  { url: samplePicture(), alt: 'Sample image 2 of 3' },
  { url: samplePicture(), alt: 'Sample image 3 of 3' },
];

/* ------------------------------------------------------------------ small page helpers */

const log = h('p', { class: 'p-ct__log', role: 'status', 'data-testid': 'ct-log' }, 'Actions you take below are reported here.');
function say(text) {
  log.textContent = text;
}

function cell(label, node) {
  return h('div', { class: 'p-ct__cell' }, [h('h3', { class: 'p-ct__subtitle' }, label), node]);
}

function section(id, title, children) {
  return h('section', { class: 'p-ct__section', id, 'aria-labelledby': `${id}-title` }, [
    h('h2', { class: 'p-ct__title', id: `${id}-title` }, title),
    ...children,
  ]);
}

function button(label, onClick, variant = 'secondary') {
  const el = h('button', { class: `c-button c-button--${variant}`, type: 'button' }, label);
  el.addEventListener('click', onClick);
  return el;
}

/* ------------------------------------------------------------------ sections */

function buttonsSection() {
  return section('ct-buttons', 'Buttons and icons', [
    h('div', { class: 'p-ct__row' }, [
      h('button', { class: 'c-button c-button--primary', type: 'button' }, 'Primary'),
      h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'Secondary'),
      h('button', { class: 'c-button c-button--danger', type: 'button' }, 'Danger'),
      h('button', { class: 'c-button c-button--primary', type: 'button', disabled: true }, 'Disabled'),
    ]),
    h(
      'ul',
      { class: 'p-ct__icons', 'aria-label': 'All icons' },
      ICON_NAMES.map((name) => h('li', { class: 'p-ct__icon' }, [icon(name), name])),
    ),
  ]);
}

function breadcrumbsSection() {
  return section('ct-breadcrumbs', 'Breadcrumbs', [
    breadcrumbs([{ label: 'Home', href: '/' }, { label: 'Shop', href: '/shop' }, { label: 'Sample product' }]),
    breadcrumbs([{ label: 'Home', href: '/' }], { label: 'Only one item' }),
  ]);
}

function priceSection() {
  return section('ct-price', 'Price', [
    h('div', { class: 'p-ct__row' }, [
      cell('Normal', price({ price_minor: 129900 })),
      cell('With paise', price({ price_minor: 129950 })),
      cell('On sale', price({ price_minor: 99900, compare_at_minor: 149900 })),
      cell('On sale, no percent', price({ price_minor: 99900, compare_at_minor: 149900 }, { showPercent: false })),
      cell('Large', price({ price_minor: 99900, compare_at_minor: 149900 }, { size: 'lg' })),
      cell('Compare-at not higher (no sale)', price({ price_minor: 99900, compare_at_minor: 99900 })),
      cell('Missing', price({ price_minor: null })),
    ]),
  ]);
}

function cardsSection() {
  const wished = new Set();
  const cards = SAMPLE_PRODUCTS.map((product) =>
    productCard(product, {
      wished: false,
      onWishlistToggle(item, heart) {
        const now = !wished.has(item.id);
        if (now) wished.add(item.id);
        else wished.delete(item.id);
        setWished(heart, item, now);
        say(`${item.name}: ${now ? 'added to' : 'removed from'} the sample wishlist.`);
      },
    }),
  );
  return section('ct-cards', 'Product cards', [
    h('div', { class: 'p-ct__grid' }, cards),
    cell('Without a wishlist heart', h('div', { class: 'p-ct__grid' }, [productCard(SAMPLE_PRODUCTS[0])])),
  ]);
}

function gallerySection() {
  const gallery = createGallery(GALLERY_IMAGES, { onChange: (i) => say(`Gallery: now showing image ${i + 1}.`), onOpen: (i) => say(`Gallery: image ${i + 1} opened (the zoom view is built in Phase 3).`) });
  const empty = createGallery([]);
  return section('ct-gallery', 'Gallery', [
    h('div', { class: 'p-ct__row' }, [
      h('div', { class: 'p-ct__cell p-ct__wide' }, [h('h3', { class: 'p-ct__subtitle' }, '3 images'), gallery.el]),
      h('div', { class: 'p-ct__cell p-ct__wide' }, [h('h3', { class: 'p-ct__subtitle' }, 'No images'), empty.el]),
    ]),
  ]);
}

function selectorsSection() {
  const sizes = createSizeSelector(
    [
      { value: 'S', label: 'S' },
      { value: 'M', label: 'M' },
      { value: 'L', label: 'L', available: false },
      { value: 'XL', label: 'XL' },
    ],
    { name: 'ct-size', onChange: (v) => say(`Size chosen: ${v}.`) },
  );
  const sizesError = createSizeSelector([{ value: 'M' }, { value: 'L' }], { name: 'ct-size-error', legend: 'Size (shows an error)' });
  sizesError.setError('Please choose a size.');
  const colors = createColorSelector(
    [
      { value: 'black', label: 'Black' },
      { value: 'navy', label: 'Navy' },
      { value: 'red', label: 'Red', available: false },
      { value: 'plain', label: 'Another colour' },
    ],
    { name: 'ct-color', onChange: (v) => say(`Colour chosen: ${v}.`) },
  );
  const q1 = createQuantityStepper({ onChange: (v) => say(`Quantity: ${v}.`) });
  const q2 = createQuantityStepper({ value: 2, max: 3, label: 'Quantity (only 3 in stock)', onChange: (v) => say(`Limited quantity: ${v}.`) });
  const q3 = createQuantityStepper({ value: 1, disabled: true, label: 'Quantity (disabled)' });
  return section('ct-selectors', 'Size, colour and quantity', [
    h('div', { class: 'p-ct__row' }, [
      cell('Size selector', sizes.el),
      cell('Size selector with error', sizesError.el),
      cell('Colour selector', colors.el),
    ]),
    h('div', { class: 'p-ct__row' }, [cell('Quantity', q1.el), cell('Quantity, max 3', q2.el), cell('Quantity, disabled', q3.el)]),
  ]);
}

function formSection() {
  const fields = [
    createFormField({
      label: 'Full name',
      name: 'ct-name',
      required: true,
      autocomplete: 'name',
      hint: 'As it should appear on the parcel.',
      validate: (v) => (v.trim().length < 2 ? 'Please enter your full name.' : null),
    }),
    createFormField({
      label: 'Email',
      name: 'ct-email',
      type: 'email',
      required: true,
      autocomplete: 'email',
      validate: (v) => (/^\S+@\S+\.\S+$/.test(v.trim()) ? null : 'Please enter a valid email address.'),
    }),
    createFormField({ label: 'Message', name: 'ct-message', as: 'textarea', rows: 4, maxlength: 500, hint: 'Optional. Up to 500 characters.' }),
    createFormField({
      label: 'Size',
      name: 'ct-select',
      as: 'select',
      required: true,
      options: [
        { value: '', label: 'Choose...' },
        { value: 's', label: 'Small' },
        { value: 'm', label: 'Medium' },
      ],
      validate: (v) => (v ? null : 'Please choose an option.'),
    }),
    createFormField({ label: 'Disabled field', name: 'ct-disabled', value: 'Cannot be edited', disabled: true }),
  ];
  const preset = createFormField({ label: 'Field with a server error', name: 'ct-server', value: 'taken@example.com', type: 'email' });
  preset.setError('This email is already registered.');

  const form = h('form', { class: 'p-ct__wide l-stack', novalidate: true, 'data-testid': 'ct-form' }, [
    ...fields.map((f) => f.el),
    h('button', { class: 'c-button c-button--primary', type: 'submit' }, 'Check the form'),
  ]);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const results = fields.map((f) => f.validate());
    const ok = results.every(Boolean);
    say(ok ? 'Form: every field is valid.' : 'Form: some fields need attention (see the messages).');
    if (ok) toast.success('The sample form is valid.');
    else toast.error('Please fix the marked fields.');
  });
  return section('ct-form', 'Form fields', [form, h('div', { class: 'p-ct__wide' }, [preset.el])]);
}

function loadMoreSection() {
  const TOTAL = 10;
  const PER_PAGE = 4;
  const grid = h('div', { class: 'p-ct__grid' });
  let shown = 0;
  let page = 0;
  let failNext = false;

  function appendCards() {
    const count = Math.min(PER_PAGE, TOTAL - shown);
    for (let i = 0; i < count; i += 1) {
      const n = shown + i + 1;
      grid.append(productCard({ id: `lm-${n}`, slug: `sample-page-item-${n}`, name: `Sample item ${n}`, image_url: samplePicture(), price_minor: 50000 + n * 1000, in_stock: true }));
    }
    shown += count;
    page += 1;
  }

  const more = createLoadMore({
    async onLoadMore() {
      more.setLoading(true);
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (failNext) {
        failNext = false;
        more.setError('Could not load more items. Please try again.');
        return;
      }
      appendCards();
      more.update({ page, pageCount: Math.ceil(TOTAL / PER_PAGE), total: TOTAL, shown });
      say(`Load more: showing ${shown} of ${TOTAL}.`);
    },
  });
  appendCards();
  more.update({ page, pageCount: Math.ceil(TOTAL / PER_PAGE), total: TOTAL, shown });

  const failBox = h('input', { type: 'checkbox', id: 'ct-fail' });
  failBox.addEventListener('change', () => {
    failNext = failBox.checked;
  });
  return section('ct-loadmore', 'Load more', [
    h('p', { class: 'p-ct__intro' }, `Shows ${PER_PAGE} of ${TOTAL} sample items. Each click waits 0.7 seconds.`),
    h('label', { for: 'ct-fail' }, [failBox, ' Make the next load fail (to see the error and retry)']),
    grid,
    more.el,
  ]);
}

function statesSection() {
  return section('ct-states', 'Empty, error and loading states', [
    cell('Empty, with a link action', emptyState({ title: 'Your cart is empty', message: 'Add something you like and it will show up here.', action: { label: 'Continue shopping', href: '/shop' } })),
    cell('Empty, with a button action', emptyState({ title: 'No orders yet', action: { label: 'Say hello', onClick: () => say('Empty state: button clicked.') } })),
    cell('Error with retry', errorState({ error: new Error('boom'), onRetry: () => say('Error state: retry clicked.') })),
    cell('Error, custom text, no retry', errorState({ title: 'We could not load this', message: 'Please check your connection.' })),
    cell('Skeleton: text', skeleton({ kind: 'text', lines: 3 })),
    cell('Skeleton: block', skeleton({ kind: 'block' })),
    cell('Skeleton: grid', skeleton({ kind: 'grid', count: 4 })),
  ]);
}

function overlaysSection() {
  const drawerBody = h('div', { class: 'l-stack' }, [
    h('p', {}, 'Drawer content. Press Escape, click the dark area or the close button to leave. Tab stays inside.'),
    h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'A focusable button'),
  ]);
  const left = createDrawer({ id: 'ct-drawer-left', label: 'Sample menu', side: 'left', content: drawerBody, onOpen: () => say('Drawer opened.'), onClose: () => say('Drawer closed.') });
  const right = createDrawer({ id: 'ct-drawer-right', label: 'Sample panel', side: 'right', content: h('p', {}, 'Right-hand drawer.') });
  document.body.append(left.el, right.el);

  return section('ct-overlays', 'Toasts, modal, confirm and drawer', [
    cell(
      'Toasts',
      h('div', { class: 'p-ct__row' }, [
        button('Success', () => toast.success('Saved. This is a success message.')),
        button('Info', () => toast.info('This is an information message.')),
        button('Warning', () => toast.warning('Only 2 left in stock.')),
        button('Error', () => toast.error('Something went wrong.')),
        button('With action', () => toast.info('Item removed.', { action: { label: 'Undo', onClick: () => say('Toast: Undo clicked.') } })),
        button('From a thrown error', () => toast.fromError(new Error('internal detail'))),
        button('Show 5 (max 3 stay)', () => ['One', 'Two', 'Three', 'Four', 'Five'].forEach((t) => toast.info(`Toast ${t}`))),
      ]),
    ),
    cell(
      'Modal and confirm',
      h('div', { class: 'p-ct__row' }, [
        button('Open modal', () => {
          const close = h('button', { class: 'c-button c-button--primary', type: 'button' }, 'Got it');
          const m = openModal({ title: 'Sample modal', content: h('p', {}, 'Focus stays inside. Escape closes it.'), actions: [close], onClose: () => say('Modal closed.') });
          close.addEventListener('click', () => m.close());
        }),
        button('Confirm', async () => say(`Confirm answered: ${(await confirmDialog({ title: 'Remove item?', message: 'This cannot be undone.', confirmLabel: 'Remove', danger: true })) ? 'yes' : 'no'}.`)),
        button('Open left drawer', () => left.open()),
        button('Open right drawer', () => right.open()),
      ]),
    ),
  ]);
}

/* ------------------------------------------------------------------ page */

async function mountChrome() {
  // Dynamic imports: if Supabase is not configured yet, the page itself must still work.
  try {
    const { mountNavbar } = await import('../components/navbar.js');
    mountNavbar({ session: null, cartCount: 2, wishlistCount: 1 });
  } catch (error) {
    say(`Navbar could not start: ${error.message}`);
  }
  try {
    const { mountFooter } = await import('../components/footer.js');
    mountFooter();
  } catch (error) {
    say(`Footer could not start: ${error.message}`);
  }
}

function render() {
  const main = document.getElementById('main');
  if (!main) return;
  replaceContent(
    main,
    h('div', { class: 'p-ct' }, [
      h('header', {}, [
        h('h1', {}, 'Components test'),
        h('p', { class: 'p-ct__intro' }, 'Developer page. Every shared component in every state, with made-up sample data. Not part of the shop.'),
        log,
      ]),
      buttonsSection(),
      breadcrumbsSection(),
      priceSection(),
      cardsSection(),
      gallerySection(),
      selectorsSection(),
      formSection(),
      loadMoreSection(),
      statesSection(),
      overlaysSection(),
    ]),
  );
}

if (typeof document !== 'undefined' && document.body?.dataset.page === 'components-test') {
  render();
  mountChrome();
}

// END OF FILE
