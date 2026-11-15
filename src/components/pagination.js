/**
 * pagination.js (PLAN_P2 file 051): "load more" pagination (PART 5 listings). Styles live in basics.css (.c-loadmore).
 * Works with the list shape { page, pageCount, total } that productService.listProducts and contentService.getArticles return.
 * The component never fetches by itself: it calls onLoadMore() and the page does the work, then calls update().
 * States: idle (button), loading (button disabled, status text), error (message + retry), done (nothing to load).
 */
import { h } from '../core/dom.js';
import { announce } from '../core/a11y.js';
import '../styles/components/basics.css';

/**
 * @param {{ onLoadMore: () => Promise<void>|void, label?: string, loadedLabel?: (shown: number, total: number) => string }} options
 * @returns {{ el: HTMLElement, update: (state: { page: number, pageCount: number, total: number, shown: number }) => void,
 *             setLoading: (loading: boolean) => void, setError: (message: string|null) => void }}
 */
export function createLoadMore({ onLoadMore, label = 'Load more', loadedLabel } = {}) {
  if (typeof onLoadMore !== 'function') throw new Error('createLoadMore(): onLoadMore is required');
  let busy = false;
  let hasMore = false;

  const status = h('p', { class: 'c-loadmore__status', role: 'status' });
  const error = h('p', { class: 'c-loadmore__error', role: 'alert' });
  error.hidden = true;
  const button = h('button', { class: 'c-button c-button--secondary', type: 'button' }, label);
  const el = h('div', { class: 'c-loadmore' }, [status, error, button]);
  el.hidden = true;

  function setLoading(loading) {
    busy = Boolean(loading);
    button.disabled = busy;
    button.classList.toggle('is-loading', busy);
    button.setAttribute('aria-busy', busy ? 'true' : 'false');
    button.textContent = busy ? 'Loading…' : error.hidden ? label : 'Try again';
  }

  function setError(message) {
    error.textContent = message ?? '';
    error.hidden = !message;
    setLoading(false);
    el.hidden = !(hasMore || message);
  }

  button.addEventListener('click', async () => {
    if (busy) return; // no duplicate loads
    setLoading(true);
    error.hidden = true;
    try {
      await onLoadMore();
      setLoading(false); // the page normally calls update(), which resets everything again
    } catch {
      setError('We could not load more items. Please try again.');
    }
  });

  return {
    el,
    update({ page, pageCount, total, shown }) {
      hasMore = Number.isInteger(page) && Number.isInteger(pageCount) && page < pageCount;
      error.hidden = true;
      status.textContent = Number.isInteger(shown) && Number.isInteger(total) && total > 0
        ? loadedLabel?.(shown, total) ?? `Showing ${shown} of ${total}`
        : '';
      setLoading(false);
      el.hidden = !hasMore && !status.textContent;
      button.hidden = !hasMore;
      if (status.textContent) announce(status.textContent);
    },
    setLoading,
    setError,
  };
}

// END OF FILE
