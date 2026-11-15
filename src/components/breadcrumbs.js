/**
 * breadcrumbs.js (PLAN_P2 file 045): a breadcrumb trail. Styles live in basics.css (.c-breadcrumbs).
 * The last item is the current page: plain text with aria-current="page", never a link.
 * Items before the last need an href; an item without one is shown as plain text.
 */
import { h } from '../core/dom.js';
import '../styles/components/basics.css';

/**
 * @param {Array<{ label: string, href?: string }>} items first item is usually Home
 * @param {{ label?: string }} [opts] accessible name of the navigation landmark
 * @returns {HTMLElement}
 */
export function breadcrumbs(items, { label = 'Breadcrumb' } = {}) {
  const clean = (Array.isArray(items) ? items : []).filter((item) => typeof item?.label === 'string' && item.label.trim());
  const last = clean.length - 1;
  const entries = clean.map((item, index) => {
    const isLast = index === last;
    let content;
    if (isLast) content = h('span', { 'aria-current': 'page' }, item.label);
    else if (item.href) content = h('a', { href: item.href }, item.label);
    else content = h('span', {}, item.label);
    return h('li', { class: 'c-breadcrumbs__item' }, [content]);
  });
  return h('nav', { class: 'c-breadcrumbs-nav', 'aria-label': label }, [h('ol', { class: 'c-breadcrumbs' }, entries)]);
}

// END OF FILE
