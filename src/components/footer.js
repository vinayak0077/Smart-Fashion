// @path: src/components/footer.js
/**
 * footer.js (PLAN_P2 file 041): the shared, data-driven footer (PART 5.1 additions, 3.11).
 * Nothing is hardcoded except the layout and the copyright year (generated here).
 *   Link columns : navigation menu "footer". Each top-level item is a column heading (it needs a link, the table
 *                  requires one); its children are the links. Top-level items with no children go into a "More" column.
 *   Legal row    : navigation menu "footer_legal" (policy pages, flat list).
 *   Brand name   : public setting store_name (falls back to the brand name used by the navbar).
 *   Seller info  : public settings seller_legal_name, seller_address, seller_gstin, seller_support_email,
 *                  seller_support_phone, seller_grievance_contact. Only the ones that exist are shown.
 *   Social links : public setting social_links = [{ "label": "Instagram", "url": "https://..." }].
 *   Fallback     : when the menu "footer_legal" has no links, the legal row is built from the content pages seeded in
 *                  038 (content_pages, via contentService.getPage) plus a Contact link. Only published pages that load are shown.
 * Mount point: <footer data-mount="footer">. Safe to call more than once (it redraws the same footer).
 */
import { h } from '../core/dom.js';
import { contentService } from '../services/content-service.js';
import '../styles/components/basics.css';
import '../styles/components/footer.css';

export const FOOTER_MENU_KEY = 'footer';
export const FOOTER_LEGAL_MENU_KEY = 'footer_legal';
const DEFAULT_BRAND = 'Smart Fashion';
/** Slugs of the policy pages seeded by supabase/seed/content_pages_templates.sql (038). */
export const POLICY_PAGE_SLUGS = ['about-us', 'shipping-policy', 'returns-policy', 'privacy-policy', 'terms-and-conditions'];

let footer = null;

/** A trimmed string, or '' when the value is missing or not text. */
function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Menu items from the adapter tree: { label, link_url, open_in_new, children }. Items without a label are skipped. */
function normalize(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      label: text(item?.label),
      url: text(item?.link_url),
      newTab: item?.open_in_new === true,
      children: normalize(item?.children),
    }))
    .filter((item) => item.label && item.url);
}

function link(item, className = 'c-footer__link') {
  const props = { class: className, href: item.url };
  if (item.newTab) {
    props.target = '_blank';
    props.rel = 'noopener noreferrer';
  }
  return h('a', props, item.label);
}

function linkList(items) {
  return h(
    'ul',
    { class: 'c-footer__list' },
    items.map((item) => h('li', {}, [link(item)])),
  );
}

function buildColumns(menu) {
  const columns = [];
  const loose = [];
  for (const item of menu) {
    if (item.children.length) {
      columns.push(
        h('nav', { class: 'c-footer__column', 'aria-label': item.label }, [
          h('h2', { class: 'c-footer__heading' }, [link(item, 'c-footer__heading-link')]),
          linkList(item.children),
        ]),
      );
    } else {
      loose.push(item);
    }
  }
  if (loose.length) {
    columns.push(
      h('nav', { class: 'c-footer__column', 'aria-label': 'More' }, [
        h('h2', { class: 'c-footer__heading' }, 'More'),
        linkList(loose),
      ]),
    );
  }
  return columns;
}

function buildSeller(settings) {
  const rows = [];
  const add = (label, value) => {
    if (value) rows.push([label, value]);
  };
  add('Sold by', text(settings.seller_legal_name));
  add('Address', text(settings.seller_address));
  add('GSTIN', text(settings.seller_gstin));
  const email = text(settings.seller_support_email);
  const phone = text(settings.seller_support_phone);
  const grievance = text(settings.seller_grievance_contact);
  const items = rows.map(([label, value]) =>
    h('div', { class: 'c-footer__fact' }, [h('dt', {}, label), h('dd', {}, value)]),
  );
  if (email) {
    items.push(
      h('div', { class: 'c-footer__fact' }, [h('dt', {}, 'Support email'), h('dd', {}, [h('a', { href: `mailto:${email}` }, email)])]),
    );
  }
  if (phone) {
    items.push(
      h('div', { class: 'c-footer__fact' }, [
        h('dt', {}, 'Support phone'),
        h('dd', {}, [h('a', { href: `tel:${phone.replace(/[^\d+]/g, '')}` }, phone)]),
      ]),
    );
  }
  if (grievance) items.push(h('div', { class: 'c-footer__fact' }, [h('dt', {}, 'Grievance contact'), h('dd', {}, grievance)]));
  return items.length ? h('dl', { class: 'c-footer__facts' }, items) : null;
}

function buildSocial(settings) {
  const list = Array.isArray(settings.social_links) ? settings.social_links : [];
  const items = list
    .map((entry) => ({ label: text(entry?.label), url: text(entry?.url) }))
    .filter((entry) => entry.label && entry.url.startsWith('https://'));
  if (!items.length) return null;
  return h('ul', { class: 'c-footer__social', 'aria-label': 'Social media' }, [
    ...items.map((entry) =>
      h('li', {}, [h('a', { class: 'c-footer__link', href: entry.url, target: '_blank', rel: 'noopener noreferrer' }, entry.label)]),
    ),
  ]);
}

function render({ menu, legal, settings, failed }) {
  const brand = text(settings.store_name) || DEFAULT_BRAND;
  const parts = [];

  const brandBlock = h('div', { class: 'c-footer__brand' }, [h('p', { class: 'c-footer__name' }, brand)]);
  const social = buildSocial(settings);
  if (social) brandBlock.append(social);
  const seller = buildSeller(settings);
  if (seller) brandBlock.append(seller);
  parts.push(brandBlock);
  parts.push(...buildColumns(menu));

  const grid = h('div', { class: 'c-footer__grid' }, parts);
  const bottom = h('div', { class: 'c-footer__bottom' }, [
    h('p', { class: 'c-footer__copyright' }, `© ${new Date().getFullYear()} ${text(settings.seller_legal_name) || brand}. All rights reserved.`),
    legal.length ? h('nav', { 'aria-label': 'Legal' }, [h('ul', { class: 'c-footer__legal' }, legal.map((item) => h('li', {}, [link(item)])))]) : null,
  ]);

  const children = [grid];
  if (failed) {
    const retry = h('button', { class: 'c-button c-button--secondary', type: 'button' }, 'Try again');
    retry.addEventListener('click', () => load());
    children.push(h('div', { class: 'c-footer__status', role: 'alert' }, [h('p', {}, 'Some footer information could not be loaded.'), retry]));
  }
  children.push(bottom);
  return h('div', { class: 'c-footer l-container' }, children);
}

/** Legal links built from content_pages when the "footer_legal" menu is empty. A page that fails to load is left out. */
async function policyLinks() {
  const results = await Promise.allSettled(POLICY_PAGE_SLUGS.map((slug) => contentService.getPage(slug)));
  const items = [];
  results.forEach((r, i) => {
    const title = r.status === 'fulfilled' ? text(r.value?.title) : '';
    if (title) items.push({ label: title, url: `/pages/${POLICY_PAGE_SLUGS[i]}`, newTab: false, children: [] });
  });
  items.push({ label: 'Contact', url: '/contact', newTab: false, children: [] });
  return items;
}

async function load() {
  const f = footer;
  f.host.setAttribute('aria-busy', 'true');
  const [menuResult, legalResult, settingsResult] = await Promise.allSettled([
    contentService.getNavigation(FOOTER_MENU_KEY),
    contentService.getNavigation(FOOTER_LEGAL_MENU_KEY),
    contentService.getPublicSettings(),
  ]);
  let legal = legalResult.status === 'fulfilled' ? normalize(legalResult.value) : [];
  if (!legal.length) legal = await policyLinks();
  const settings = settingsResult.status === 'fulfilled' && settingsResult.value ? settingsResult.value : {};
  f.host.replaceChildren(
    render({
      menu: menuResult.status === 'fulfilled' ? normalize(menuResult.value) : [],
      legal,
      settings,
      failed: [menuResult, legalResult, settingsResult].some((r) => r.status === 'rejected'),
    }),
  );
  f.host.removeAttribute('aria-busy');
}

/**
 * @param {{ mount?: HTMLElement }} [options]
 * @returns {{ el: HTMLElement, ready: Promise<void> }}
 */
export function mountFooter(options = {}) {
  if (!footer) {
    const host = options.mount ?? document.querySelector('[data-mount="footer"]');
    if (!host) throw new Error('mountFooter(): this page has no <footer data-mount="footer">');
    footer = { host, ready: null };
    footer.ready = load();
  }
  return { el: footer.host, ready: footer.ready };
}

/** Tests only: forget the mounted footer. */
export function resetFooterForTests() {
  footer?.host.replaceChildren();
  footer = null;
}

// END OF FILE
