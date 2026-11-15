// Read-only reviews section (Phase 3, plan item 026): rating summary + list + "Load more".
// The component holds no data code. product.js (item 027) passes the data and callbacks:
//   createReviewsSection({
//     ratingAvg,            number|null   products.rating_avg (server-cached, null = no reviews)
//     ratingCount,          number        products.rating_count
//     reviews,              Review[]      first page (CONTRACTS section 2 Review shape)
//     hasMore,              boolean       are there more pages?
//     loadMore,             async () => ({ items: Review[], hasMore: boolean })   // optional
//     canWrite,             boolean       true only when reviewService.canReview() was true
//     onWrite,              () => void    "Write a review" click (the form itself is Phase 6)
//   })
// All review text is set as text, never as HTML.

import { h } from '../core/dom.js';

const dateFormat = new Intl.DateTimeFormat('en-IN', { year: 'numeric', month: 'short', day: 'numeric' });

function formatDate(value) {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : dateFormat.format(d);
}

function stars(rating) {
  const whole = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return h('span', { class: 'reviews__stars', 'aria-hidden': 'true' }, '★'.repeat(whole) + '☆'.repeat(5 - whole));
}

function reviewItem(review) {
  const rating = Number(review.rating) || 0;
  const date = formatDate(review.created_at);
  const meta = [h('span', { class: 'reviews__date' }, date)];
  if (review.verified_purchase) meta.unshift(h('span', { class: 'reviews__verified' }, 'Verified purchase'));

  const children = [
    h('div', { class: 'reviews__item-head' }, [
      stars(rating),
      h('span', { class: 'c-sr-only' }, `${rating} out of 5 stars`),
    ]),
  ];
  if (review.title) children.push(h('h3', { class: 'reviews__item-title' }, String(review.title)));
  if (review.body) children.push(h('p', { class: 'reviews__body' }, String(review.body)));
  children.push(h('p', { class: 'reviews__meta' }, meta));
  return h('li', { class: 'reviews__item' }, children);
}

export function createReviewsSection(options = {}) {
  const { ratingAvg = null, ratingCount = 0, reviews = [], hasMore = false, loadMore, canWrite = false, onWrite } = options;

  const root = h('section', { class: 'reviews', 'aria-labelledby': 'reviews-title' });
  const list = h('ul', { class: 'reviews__list' });
  const status = h('p', { class: 'c-sr-only', role: 'status', 'aria-live': 'polite' });
  const moreHolder = h('div', { class: 'reviews__more' });
  let more = Boolean(hasMore && typeof loadMore === 'function');

  const count = Number(ratingCount) || 0;
  const hasRating = count > 0 && ratingAvg !== null && ratingAvg !== undefined && Number.isFinite(Number(ratingAvg));

  const summary = h('div', { class: 'reviews__summary' });
  if (hasRating) {
    summary.append(
      h('p', { class: 'reviews__avg' }, [
        h('span', { class: 'reviews__avg-number' }, Number(ratingAvg).toFixed(1)),
        h('span', { class: 'reviews__avg-of' }, ' out of 5'),
      ]),
      stars(ratingAvg),
      h('p', { class: 'reviews__count' }, `${count} ${count === 1 ? 'review' : 'reviews'}`),
    );
  } else {
    summary.append(h('p', { class: 'reviews__count' }, 'No reviews yet.'));
  }

  const head = h('div', { class: 'reviews__head' }, [h('h2', { id: 'reviews-title', class: 'reviews__title' }, 'Customer reviews'), summary]);
  if (canWrite && typeof onWrite === 'function') {
    head.append(h('button', { type: 'button', class: 'reviews__write', onClick: () => onWrite() }, 'Write a review'));
  }

  function renderMoreButton() {
    moreHolder.replaceChildren();
    if (!more) return;
    const button = h('button', { type: 'button', class: 'reviews__load' }, 'Show more reviews');
    button.addEventListener('click', async () => {
      moreHolder.querySelector('.reviews__error')?.remove();
      button.disabled = true;
      button.textContent = 'Loading...';
      try {
        const result = await loadMore();
        const items = Array.isArray(result?.items) ? result.items : [];
        const before = list.children.length;
        for (const review of items) list.append(reviewItem(review));
        more = Boolean(result?.hasMore) && items.length > 0;
        status.textContent = `${items.length} more reviews loaded.`;
        list.children[before]?.setAttribute('tabindex', '-1');
        list.children[before]?.focus();
        renderMoreButton();
      } catch {
        button.disabled = false;
        button.textContent = 'Show more reviews';
        status.textContent = 'Could not load more reviews. Please try again.';
        moreHolder.append(h('p', { class: 'reviews__error', role: 'alert' }, 'Could not load more reviews. Please try again.'));
      }
    });
    moreHolder.append(button);
  }

  for (const review of Array.isArray(reviews) ? reviews : []) list.append(reviewItem(review));
  renderMoreButton();

  root.append(head, status);
  if (list.children.length) root.append(list);
  root.append(moreHolder);
  return { el: root };
}

// END OF FILE
