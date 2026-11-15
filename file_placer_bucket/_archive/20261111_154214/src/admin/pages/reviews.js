// @path: src/admin/pages/reviews.js
/**
 * Reviews list (PLAN_P8_reviews 011): search (product, title, text), the Show filter (state), sort, numbered pages (data-table),
 * count cards, Export CSV, and a drawer that shows one review in full with the moderation actions.
 * Everything goes through adminReviewService; the database checks reviews.moderate again and recalculates the public rating
 * from APPROVED reviews only. This page never changes a rating itself.
 */
import { toast } from '../../components/toast.js';
import { h } from '../../core/dom.js';
import { userMessage } from '../../core/errors.js';
import { adminReviewService } from '../../services/admin-review-service.js';
import { createDataTable } from '../components/data-table.js';
import { createAdminDrawer } from '../components/drawer.js';
import { createReviewActions } from '../components/review-actions.js';
import { createStatCard } from '../components/stat-card.js';
import { customerReference, excerpt, ratingWords, REVIEW_FILTER_LABELS, REVIEW_FILTERS, reviewFlags, reviewStateLabel, starsText } from '../lib/review-model.js';
import { reviewsCsv, indiaDate } from '../lib/reviews-csv.js';
import { downloadTextFile } from '../lib/download-text.js';
import { initAdminPage } from '../guard.js';
import { mountAdminLayout } from '../layout.js';
import '../../styles/components/basics.css';
import '../../styles/admin/orders.css';
import '../../styles/admin/reviews.css';

const CARDS = [
  { key: 'pending', label: 'Waiting for review', hint: 'Need a decision' },
  { key: 'approved', label: 'Approved', hint: 'Shown on the shop and in ratings' },
  { key: 'hidden', label: 'Hidden', hint: 'Taken off the shop' },
  { key: 'rejected', label: 'Rejected', hint: 'Not allowed' },
];

function badge(text, tone) {
  return h('span', { class: `a-orders__badge a-orders__badge--${tone}` }, text);
}

function stateTone(status) {
  if (status === 'approved') return 'good';
  if (status === 'pending') return 'warn';
  return 'neutral';
}

function stars(rating) {
  const text = starsText(rating);
  if (!text) return h('span', {}, '');
  return h('span', { class: 'a-reviews__stars', role: 'img', 'aria-label': ratingWords(rating) }, text);
}

function detailRow(label, value) {
  return h('div', { class: 'a-reviews__detail' }, [h('dt', {}, label), h('dd', {}, value)]);
}

function productFacts(product) {
  const p = product || {};
  const count = Number(p.rating_count);
  const average = Number(p.rating_avg ?? p.rating_average);
  if (!Number.isFinite(count) || !Number.isFinite(average)) return null;
  return h(
    'p',
    { class: 'a-orders__hint' },
    count > 0
      ? `Public rating of this product now: ${average.toFixed(1)} from ${count} approved review${count === 1 ? '' : 's'}.`
      : 'This product has no approved reviews yet, so it shows no public rating.',
  );
}

async function main() {
  const ctx = await initAdminPage();
  if (!ctx) return;
  const layout = mountAdminLayout({ ctx, title: 'Reviews' });

  const cards = new Map(CARDS.map((c) => [c.key, createStatCard({ label: c.label, value: '—', hint: c.hint })]));
  const cardRow = h('div', { class: 'a-orders__cards' }, [...cards.values()].map((c) => c.el));

  let table = null;
  let drawer = null;

  function ensureDrawer() {
    if (!drawer) drawer = createAdminDrawer({ title: 'Review' });
    if (!drawer.el.isConnected) document.body.append(drawer.el);
    return drawer;
  }

  async function openReview(id) {
    let data = null;
    try {
      data = await adminReviewService.get(id);
    } catch (error) {
      toast.fromError(error);
      return;
    }
    const review = data?.review || null;
    if (!review) {
      toast.error('This review could not be found. Reload the page.');
      return;
    }
    const flags = reviewFlags(review);
    const details = h('dl', { class: 'a-reviews__details' }, [
      detailRow('Product', review.product_name || data?.product?.name || data?.product?.title || ''),
      detailRow('Rating', stars(review.rating)),
      detailRow('Customer', customerReference(review)),
      detailRow('State', badge(reviewStateLabel(review.status), stateTone(review.status))),
      detailRow('Submitted (India time)', indiaDate(review.created_at)),
      detailRow('Last changed (India time)', indiaDate(review.updated_at)),
    ]);
    const body = h('div', { class: 'a-reviews__drawer' }, [
      details,
      flags.length ? h('p', { class: 'a-reviews__flags' }, flags.join(' · ')) : null,
      h('div', { class: 'a-orders__block' }, [
        review.title ? h('h3', { class: 'a-orders__subheading' }, review.title) : null,
        h('p', { class: 'a-reviews__text' }, review.body || 'The customer wrote no text.'),
      ]),
      productFacts(data?.product),
      review.staff_note ? h('div', { class: 'a-orders__block' }, [h('h3', { class: 'a-orders__subheading' }, 'Staff note'), h('p', { class: 'a-reviews__text' }, review.staff_note)]) : null,
      createReviewActions({
        review,
        onChanged: async () => {
          if (drawer) drawer.close();
          await table.reload();
        },
      }).el,
    ]);
    const close = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Close');
    const d = ensureDrawer();
    d.setTitle('Review');
    d.setBody(body);
    d.setActions([close]);
    close.addEventListener('click', () => d.close());
    d.open();
  }

  table = createDataTable({
    caption: 'Reviews',
    searchLabel: 'Search reviews',
    searchPlaceholder: 'Product, title or text',
    rowLabel: (row) => row.product_name || '',
    columns: [
      {
        key: 'product_name',
        label: 'Product',
        sortable: true,
        render: (row) => {
          const open = h('button', { type: 'button', class: 'a-reviews__open' }, row.product_name || 'Open');
          open.addEventListener('click', () => openReview(row.id));
          return open;
        },
      },
      { key: 'rating', label: 'Rating', sortable: true, render: (row) => stars(row.rating) },
      {
        key: 'review',
        label: 'Review',
        render: (row) => {
          const flags = reviewFlags(row);
          return h('span', {}, [
            row.title ? h('span', { class: 'a-reviews__title' }, row.title) : null,
            h('span', { class: 'a-reviews__sub' }, excerpt(row.body)),
            flags.length ? h('span', { class: 'a-reviews__flags' }, flags.join(' · ')) : null,
          ]);
        },
      },
      { key: 'customer', label: 'Customer', render: (row) => customerReference(row) },
      { key: 'status', label: 'State', sortable: true, render: (row) => badge(reviewStateLabel(row.status), stateTone(row.status)) },
      { key: 'created_at', label: 'Submitted', sortable: true, render: (row) => indiaDate(row.created_at) },
      {
        key: 'actions',
        label: 'Actions',
        render: (row) => {
          const open = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Review');
          open.addEventListener('click', () => openReview(row.id));
          return open;
        },
      },
    ],
    filters: [{ key: 'status', label: 'Show', type: 'select', options: REVIEW_FILTERS.map((value) => ({ value, label: REVIEW_FILTER_LABELS[value] || value })) }],
    emptyState: { title: 'No reviews found', message: 'Try a different search or filter.' },
    fetchPage: async (query) => {
      const { rows, total, counts } = await adminReviewService.list(query);
      for (const [key, card] of cards) card.setValue(typeof counts?.[key] === 'number' ? String(counts[key]) : '—');
      return { rows, total };
    },
  });

  const exportBtn = h('button', { type: 'button', class: 'c-button c-button--secondary' }, 'Export CSV');
  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const state = table.getState();
      const rows = await adminReviewService.exportRows({ search: state.search, filters: state.filters, sortBy: state.sortBy, sortDir: state.sortDir });
      downloadTextFile(`reviews-${new Date().toISOString().slice(0, 10)}.csv`, reviewsCsv(rows), 'text/csv');
      toast.success(rows.length ? 'The CSV file was downloaded.' : 'The CSV file was downloaded (no reviews matched).');
    } catch (error) {
      toast.fromError(error);
    }
    exportBtn.disabled = false;
  });

  const status = h('p', { class: 'a-orders__status', role: 'status' });
  layout.content.append(
    h('p', { class: 'a-orders__lead' }, 'Decide which customer reviews appear on the shop. Only approved reviews count in a product rating, and the server recalculates that rating every time you moderate. Hiding or rejecting a review needs a short reason.'),
    cardRow,
    h('div', { class: 'a-orders__toolbar' }, [exportBtn]),
    status,
    table.el,
  );
  try {
    await table.reload();
  } catch (error) {
    status.textContent = `${userMessage(error)} Reload the page to try again.`;
  }
}

main();

// END OF FILE
