/**
 * In-memory adapter (PLAN_P2 file 035). Same repository interfaces as the Supabase adapter, no network.
 * Used by: contract tests (tests/contract), unit tests, and proof that the backend can be replaced (PART 4 Phase 2 item 6).
 *
 * HONEST LIMITS (DECISIONS_LOG P2-19):
 *  - catalog, cart, wishlist, address, profile, auth and content really work in memory.
 *  - pricing.quoteCart is a SIMPLIFIED test quote: sums unit prices, no tax, no shipping, no coupons.
 *    The real rules live in the SQL function quote_cart and are tested there (t02).
 *  - order, returns, review, support write methods throw SERVER_ERROR "not available yet", exactly like the Supabase adapter (P2-10, P2-11).
 *  - Method arguments of repositories whose Supabase code I did not read (profile, address, content) follow P2-16.
 *
 * Nothing here imports a backend library.
 */
import { AppError } from '../../core/errors.js';
import { setRepos } from '../../repositories/registry.js';

export const MEMORY_PAGE_SIZE = 12;
const MAX_LINE_QUANTITY = 100;
const MAX_LINES = 100;
const MAX_ADDRESSES = 20;
const NEW_DAYS = 30;

/** Deterministic UUID-shaped id for tests: uid(1) -> 00000000-0000-4000-8000-000000000001 */
export function uid(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/**
 * A small catalogue used by the contract tests.
 * Products 1-3 are in stock; product 4 is sold out; product 5 is on sale.
 */
export function sampleCatalog(now = Date.now()) {
  const day = 86400000;
  const variant = (n, color, size, price, stock, compare = null) => ({
    id: uid(n), sku: `SKU-${n}`, color, color_slug: color.toLowerCase(), size, price_minor: price, compare_at_minor: compare, stock,
  });
  return {
    categories: [
      { id: uid(900), slug: 'shirts', name: 'Shirts', parent_id: null, image_url: null, sort_order: 1, description: null },
      { id: uid(901), slug: 'casual-shirts', name: 'Casual shirts', parent_id: uid(900), image_url: null, sort_order: 2, description: null },
      { id: uid(902), slug: 'jeans', name: 'Jeans', parent_id: null, image_url: null, sort_order: 3, description: null },
    ],
    collections: [
      { id: uid(950), slug: 'summer', name: 'Summer', description: null, image_url: null, type: 'manual', product_slugs: ['linen-shirt', 'blue-jeans'] },
      { id: uid(951), slug: 'sale', name: 'Sale', description: null, image_url: null, type: 'auto_sale' },
      { id: uid(952), slug: 'new', name: 'New', description: null, image_url: null, type: 'auto_new' },
    ],
    products: [
      { id: uid(1), slug: 'linen-shirt', name: 'Linen shirt', created_at: new Date(now - 2 * day).toISOString(), rating_avg: 4.5, rating_count: 10, category_slugs: ['casual-shirts'], related: [], variants: [variant(11, 'White', 'M', 129900, 5), variant(12, 'White', 'L', 129900, 2)] },
      { id: uid(2), slug: 'blue-jeans', name: 'Blue jeans', created_at: new Date(now - 90 * day).toISOString(), rating_avg: 4.1, rating_count: 3, category_slugs: ['jeans'], related: [uid(1)], variants: [variant(21, 'Blue', '32', 199900, 4), variant(22, 'Blue', '34', 199900, 0)] },
      { id: uid(3), slug: 'oxford-shirt', name: 'Oxford shirt', created_at: new Date(now - 60 * day).toISOString(), rating_avg: null, rating_count: 0, category_slugs: ['shirts'], related: [], variants: [variant(31, 'Blue', 'M', 149900, 3)] },
      { id: uid(4), slug: 'sold-out-tee', name: 'Sold out tee', created_at: new Date(now - 40 * day).toISOString(), rating_avg: 3, rating_count: 1, category_slugs: ['shirts'], related: [], variants: [variant(41, 'Black', 'M', 59900, 0)] },
      { id: uid(5), slug: 'sale-chinos', name: 'Sale chinos', created_at: new Date(now - 120 * day).toISOString(), rating_avg: 4.8, rating_count: 7, category_slugs: ['jeans'], related: [], variants: [variant(51, 'Khaki', '32', 99900, 6, 149900)] },
    ],
  };
}

const copy = (value) => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

function withoutSlugs(c) {
  const rest = { ...c };
  delete rest.product_slugs;
  return rest;
}

function checkSignal(opts) {
  if (opts?.signal?.aborted) throw new AppError('NETWORK', 'The request was cancelled.', { aborted: true });
}

function pending(name, n) {
  return new AppError('SERVER_ERROR', `${name} is not available yet.`, { pending: n });
}

function pageNumber(page) {
  const n = Number(page);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

function cleanLines(lines) {
  if (!Array.isArray(lines)) throw new AppError('VALIDATION_FAILED', 'The cart is not valid.');
  const by = new Map();
  for (const l of lines) {
    const qty = Number(l?.quantity);
    if (typeof l?.variant_id !== 'string' || !l.variant_id || !Number.isInteger(qty)) {
      throw new AppError('VALIDATION_FAILED', 'The cart is not valid.');
    }
    if (qty < 1) continue;
    by.set(l.variant_id, Math.min(MAX_LINE_QUANTITY, (by.get(l.variant_id) ?? 0) + qty));
  }
  if (by.size > MAX_LINES) throw new AppError('VALIDATION_FAILED', 'The cart has too many different items.');
  return [...by].map(([variant_id, quantity]) => ({ variant_id, quantity }));
}

/**
 * @param {ReturnType<typeof sampleCatalog> & { content?: object }} [seed]
 * @param {{ now?: () => number }} [options]
 * @returns {{ repos: Record<string, any>, state: any }}
 */
export function createMemoryBackend(seed = sampleCatalog(), options = {}) {
  const now = options.now ?? (() => Date.now());
  const state = {
    products: copy(seed.products ?? []),
    categories: copy(seed.categories ?? []),
    collections: copy(seed.collections ?? []),
    content: copy(seed.content ?? {}),
    users: new Map(), // email -> { id, email, password, roles, full_name }
    session: null, // Session | null
    profiles: new Map(),
    carts: new Map(), // userId -> lines
    wishlists: new Map(), // userId -> items
    addresses: new Map(), // userId -> addresses
    listeners: new Set(),
    seq: 1000,
  };
  const nextId = () => uid(++state.seq);

  function needUser() {
    if (!state.session) throw new AppError('AUTH_REQUIRED');
    return state.session.userId;
  }

  function setSession(next) {
    state.session = next;
    for (const fn of [...state.listeners]) fn(copy(next));
  }

  // ---------- catalog ----------
  const variantById = () => new Map(state.products.flatMap((p) => p.variants.map((v) => [v.id, { v, p }])));
  const inStock = (p) => p.variants.some((v) => v.stock > 0);
  const lowest = (p) => p.variants.reduce((a, v) => (a === null || v.price_minor < a.price_minor ? v : a), null);

  function summary(p) {
    const low = lowest(p);
    const badges = [];
    if ((low?.compare_at_minor ?? null) !== null) badges.push('sale');
    if (now() - Date.parse(p.created_at) < NEW_DAYS * 86400000) badges.push('new');
    return {
      id: p.id, slug: p.slug, name: p.name, image_url: p.image_url ?? null,
      price_minor: low ? low.price_minor : 0, compare_at_minor: low?.compare_at_minor ?? null,
      in_stock: inStock(p), badges, rating_avg: p.rating_avg ?? null, rating_count: p.rating_count ?? 0,
    };
  }

  function paginate(list, page) {
    const total = list.length;
    const pageCount = Math.max(1, Math.ceil(total / MEMORY_PAGE_SIZE));
    const current = Math.min(pageNumber(page), pageCount);
    const start = (current - 1) * MEMORY_PAGE_SIZE;
    return { items: list.slice(start, start + MEMORY_PAGE_SIZE).map(summary), page: current, pageCount, total };
  }

  const byNewest = (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at);

  function sorted(list, sort, order = new Map()) {
    const out = [...list];
    const price = (p) => summary(p).price_minor;
    if (sort === 'price_asc') out.sort((a, b) => price(a) - price(b) || byNewest(a, b));
    else if (sort === 'price_desc') out.sort((a, b) => price(b) - price(a) || byNewest(a, b));
    else if (sort === 'rating') out.sort((a, b) => (b.rating_avg ?? -1) - (a.rating_avg ?? -1) || (b.rating_count ?? 0) - (a.rating_count ?? 0) || byNewest(a, b));
    else if (sort === 'featured') out.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9) || byNewest(a, b));
    else out.sort(byNewest);
    return out;
  }

  const catalog = {
    async getProductBySlug(slug, opts = {}) {
      checkSignal(opts);
      const p = state.products.find((x) => x.slug === slug);
      if (!p) throw new AppError('NOT_FOUND');
      const colors = [...new Map(p.variants.map((v) => [v.color_slug, { id: `${p.id}:${v.color_slug}`, slug: v.color_slug, name: v.color, swatch_hex: null }])).values()];
      return copy({
        ...summary(p),
        short_description: null,
        description_md: p.description_md ?? '',
        variants: p.variants.map(({ stock: _stock, ...v }) => ({ ...v, color_hex: null, image_url: null })),
        colors,
        images: [],
        category_slugs: p.category_slugs ?? [],
        fit: null,
        size_guide: null,
        meta_title: null,
        meta_description: null,
        version: 1,
      });
    },

    async listProducts(query = {}, opts = {}) {
      checkSignal(opts);
      const { filters = {}, sort = 'featured', page = 1 } = query ?? {};
      let list = [...state.products];
      const order = new Map();

      if (filters.category) {
        const cat = state.categories.find((c) => c.slug === String(filters.category));
        if (!cat) return paginate([], page);
        const slugs = new Set([cat.slug, ...state.categories.filter((c) => c.parent_id === cat.id).map((c) => c.slug)]);
        list = list.filter((p) => (p.category_slugs ?? []).some((s) => slugs.has(s)));
      }
      if (filters.collection) {
        const col = state.collections.find((c) => c.slug === String(filters.collection));
        if (!col) return paginate([], page);
        if (col.type === 'manual') {
          const slugs = col.product_slugs ?? [];
          list = list.filter((p) => slugs.includes(p.slug));
          slugs.forEach((s, i) => { const p = state.products.find((x) => x.slug === s); if (p) order.set(p.id, i); });
        } else if (col.type === 'auto_sale') {
          list = list.filter((p) => summary(p).compare_at_minor !== null);
        } else if (col.type === 'auto_new') {
          list = sorted(list, 'newest').slice(0, 24);
        }
      }
      const sizes = Array.isArray(filters.size) ? filters.size.filter(Boolean) : [];
      if (sizes.length) list = list.filter((p) => p.variants.some((v) => sizes.includes(v.size)));
      const colors = Array.isArray(filters.color) ? filters.color.filter(Boolean) : [];
      if (colors.length) list = list.filter((p) => p.variants.some((v) => colors.includes(v.color_slug)));
      if (Number.isFinite(filters.priceMin)) list = list.filter((p) => summary(p).price_minor >= filters.priceMin);
      if (Number.isFinite(filters.priceMax)) list = list.filter((p) => summary(p).price_minor <= filters.priceMax);
      if (filters.inStock) list = list.filter(inStock);

      return paginate(sorted(list, sort, order), page);
    },

    async search(q, opts = {}) {
      checkSignal(opts);
      const text = String(q ?? '').replace(/[%_*,()\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).toLowerCase();
      if (!text) return { items: [], total: 0 };
      const hits = sorted(state.products.filter((p) => p.name.toLowerCase().includes(text) || (p.short_description ?? '').toLowerCase().includes(text)), 'newest');
      const { items, total } = paginate(hits, opts.page ?? 1);
      return { items, total };
    },

    async getRelated(productId, opts = {}) {
      checkSignal(opts);
      const p = state.products.find((x) => x.id === productId);
      if (!p) return [];
      const ids = [...(p.related ?? [])];
      for (const other of state.products) {
        if (ids.length >= 8) break;
        if (other.id !== p.id && !ids.includes(other.id) && (other.category_slugs ?? []).some((s) => (p.category_slugs ?? []).includes(s))) ids.push(other.id);
      }
      return ids.map((id) => state.products.find((x) => x.id === id)).filter(Boolean).map(summary);
    },

    async getSummariesByIds(productIds, opts = {}) {
      checkSignal(opts);
      const ids = [...new Set((productIds ?? []).filter(Boolean))];
      return ids.map((id) => state.products.find((x) => x.id === id)).filter(Boolean).map(summary);
    },

    async getVariantDisplay(variantIds, opts = {}) {
      checkSignal(opts);
      const map = variantById();
      const out = {};
      for (const id of new Set((variantIds ?? []).filter(Boolean))) {
        const hit = map.get(id);
        if (hit) out[id] = { image_url: hit.p.image_url ?? null, slug: hit.p.slug };
      }
      return out;
    },

    async getAvailability(variantIds, opts = {}) {
      checkSignal(opts);
      const map = variantById();
      return Object.fromEntries([...new Set((variantIds ?? []).filter(Boolean))].map((id) => [id, { available: Math.max(0, map.get(id)?.v.stock ?? 0) }]));
    },

    async listCategories(opts = {}) {
      checkSignal(opts);
      return copy([...state.categories].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)));
    },
    async getCategoryBySlug(slug, opts = {}) {
      checkSignal(opts);
      const c = state.categories.find((x) => x.slug === slug);
      if (!c) throw new AppError('NOT_FOUND');
      return copy(c);
    },
    async listCollections(opts = {}) {
      checkSignal(opts);
      return copy(state.collections.map(withoutSlugs));
    },
    async getCollectionBySlug(slug, opts = {}) {
      checkSignal(opts);
      const c = state.collections.find((x) => x.slug === slug);
      if (!c) throw new AppError('NOT_FOUND');
      const rest = withoutSlugs(c);
      return copy(rest);
    },
  };

  // ---------- cart ----------
  const cart = {
    async load(opts = {}) {
      checkSignal(opts);
      return copy(state.carts.get(needUser()) ?? []);
    },
    async replace(lines, opts = {}) {
      checkSignal(opts);
      const clean = cleanLines(lines);
      state.carts.set(needUser(), clean);
      return copy(clean);
    },
    async merge(guestLines, opts = {}) {
      checkSignal(opts);
      const incoming = cleanLines(guestLines);
      const id = needUser();
      const merged = cleanLines([...(state.carts.get(id) ?? []), ...incoming]);
      state.carts.set(id, merged);
      return copy(merged);
    },
  };

  // ---------- wishlist ----------
  const wishlist = {
    async list(opts = {}) {
      checkSignal(opts);
      return copy([...(state.wishlists.get(needUser()) ?? [])].reverse());
    },
    async add(item, opts = {}) {
      checkSignal(opts);
      if (!item?.productId || typeof item.productId !== 'string') throw new AppError('VALIDATION_FAILED', 'That item is not valid.');
      const id = needUser();
      const list = state.wishlists.get(id) ?? [];
      const color = item.colorId ?? null;
      const variant = item.variantId ?? null;
      if (!list.some((x) => x.product_id === item.productId && x.color_id === color && x.variant_id === variant)) {
        list.push({ id: nextId(), product_id: item.productId, color_id: color, variant_id: variant, added_at: new Date(now()).toISOString() });
      }
      state.wishlists.set(id, list);
    },
    async remove(productId, opts = {}) {
      checkSignal(opts);
      const id = needUser();
      state.wishlists.set(id, (state.wishlists.get(id) ?? []).filter((x) => x.product_id !== productId));
    },
    async clear(opts = {}) {
      checkSignal(opts);
      state.wishlists.set(needUser(), []);
    },
  };

  // ---------- addresses ----------
  const address = {
    async list(opts = {}) {
      checkSignal(opts);
      return copy(state.addresses.get(needUser()) ?? []);
    },
    async create(a, opts = {}) {
      checkSignal(opts);
      const id = needUser();
      const list = state.addresses.get(id) ?? [];
      if (list.length >= MAX_ADDRESSES) throw new AppError('VALIDATION_FAILED', 'You can save up to 20 addresses.');
      const row = { line2: null, landmark: null, ...a, id: nextId(), is_default: list.length === 0 || Boolean(a?.is_default) };
      if (row.is_default) list.forEach((x) => { x.is_default = false; });
      list.push(row);
      state.addresses.set(id, list);
      return copy(row);
    },
    async update(addressId, patch, opts = {}) {
      checkSignal(opts);
      const list = state.addresses.get(needUser()) ?? [];
      const row = list.find((x) => x.id === addressId);
      if (!row) throw new AppError('NOT_FOUND');
      const rest = { ...(patch ?? {}) };
      delete rest.id;
      delete rest.is_default;
      Object.assign(row, rest);
      return copy(row);
    },
    async remove(addressId, opts = {}) {
      checkSignal(opts);
      const uidNow = needUser();
      const list = state.addresses.get(uidNow) ?? [];
      const next = list.filter((x) => x.id !== addressId);
      if (next.length === list.length) throw new AppError('NOT_FOUND');
      if (!next.some((x) => x.is_default) && next[0]) next[0].is_default = true;
      state.addresses.set(uidNow, next);
    },
    async setDefault(addressId, opts = {}) {
      checkSignal(opts);
      const list = state.addresses.get(needUser()) ?? [];
      if (!list.some((x) => x.id === addressId)) throw new AppError('NOT_FOUND');
      list.forEach((x) => { x.is_default = x.id === addressId; });
    },
  };

  // ---------- profile ----------
  const profile = {
    async get(opts = {}) {
      checkSignal(opts);
      const id = needUser();
      const p = state.profiles.get(id) ?? { id, full_name: '', phone: null, avatar_url: null, marketing_opt_in: false };
      state.profiles.set(id, p);
      return copy(p);
    },
    async update(patch, opts = {}) {
      checkSignal(opts);
      const current = await profile.get(opts);
      const allowed = ['full_name', 'phone', 'marketing_opt_in'];
      for (const k of allowed) if (patch && k in patch) current[k] = patch[k];
      state.profiles.set(current.id, current);
      return copy(current);
    },
    async uploadAvatar(file, opts = {}) {
      checkSignal(opts);
      const current = await profile.get(opts);
      current.avatar_url = `memory://avatars/${current.id}`;
      state.profiles.set(current.id, current);
      return { avatar_url: current.avatar_url };
    },
    async requestDeletion(reason, opts = {}) {
      checkSignal(opts);
      needUser();
    },
  };

  // ---------- auth ----------
  const toSession = (u) => ({ userId: u.id, email: u.email, emailConfirmed: true, roles: [...u.roles], aal: 'aal1' });

  const auth = {
    async signUp({ email, password, fullName } = {}, opts = {}) {
      checkSignal(opts);
      const key = String(email ?? '').trim().toLowerCase();
      if (!key || !password || String(password).length < 8) throw new AppError('VALIDATION_FAILED');
      // Same answer whether or not the address exists (no account enumeration).
      if (!state.users.has(key)) state.users.set(key, { id: nextId(), email: key, password, roles: [], full_name: fullName ?? '' });
      return { needsEmailConfirmation: true };
    },
    async signInWithPassword({ email, password } = {}, opts = {}) {
      checkSignal(opts);
      const u = state.users.get(String(email ?? '').trim().toLowerCase());
      if (!u || u.password !== password) throw new AppError('AUTH_REQUIRED', 'Email or password is not correct.');
      const s = toSession(u);
      setSession(s);
      return copy(s);
    },
    async signInWithOAuth() {
      throw new AppError('CONFIG_MISSING', 'Google sign-in is not available in the in-memory adapter.');
    },
    async signOut(opts = {}) {
      checkSignal(opts);
      setSession(null);
    },
    async getSession(opts = {}) {
      checkSignal(opts);
      return copy(state.session);
    },
    async refresh(opts = {}) {
      checkSignal(opts);
      return copy(state.session);
    },
    async requestPasswordReset() {},
    async updatePassword(newPassword, opts = {}) {
      checkSignal(opts);
      const id = needUser();
      const u = [...state.users.values()].find((x) => x.id === id);
      if (u) u.password = newPassword;
    },
    onAuthStateChange(handler) {
      state.listeners.add(handler);
      return () => state.listeners.delete(handler);
    },
    async listMfaFactors() {
      return [];
    },
    async hasPermission(key, opts = {}) {
      checkSignal(opts);
      return Boolean(state.session?.roles.includes('owner') || state.session?.roles.includes(key));
    },
  };

  // ---------- pricing (SIMPLIFIED test quote, see header) ----------
  const pricing = {
    async quoteCart({ items, couponCode, shippingMethod, signal } = {}) {
      checkSignal({ signal });
      const map = variantById();
      const lines = cleanLines(items ?? []).map((l) => {
        const hit = map.get(l.variant_id);
        const issues = [];
        let unit = 0;
        let compare = null;
        let name = '';
        let color = '';
        let size = '';
        if (!hit) issues.push('unavailable');
        else {
          unit = hit.v.price_minor; compare = hit.v.compare_at_minor; name = hit.p.name; color = hit.v.color; size = hit.v.size;
          if (hit.v.stock <= 0) issues.push('out_of_stock');
          else if (hit.v.stock < l.quantity) issues.push('insufficient_stock');
        }
        return {
          variant_id: l.variant_id, product_name: name, color, size, unit_price_minor: unit, compare_at_minor: compare,
          quantity: l.quantity, line_subtotal_minor: unit * l.quantity, line_discount_minor: 0, tax_minor: 0, issues,
          available_quantity: hit ? Math.max(0, hit.v.stock) : 0,
        };
      });
      const subtotal = lines.reduce((n, l) => n + l.line_subtotal_minor, 0);
      return {
        lines,
        coupon: couponCode ? { code: String(couponCode), valid: false, error_code: 'COUPON_INVALID', discount_minor: 0 } : null,
        shipping: { method: shippingMethod || 'standard', charge_minor: 0, estimated_min_days: 3, estimated_max_days: 5, serviceable: true, reason: null },
        cod_charge_minor: 0,
        tax: { total_minor: 0, breakup: [] },
        subtotal_minor: subtotal,
        discount_total_minor: 0,
        total_minor: subtotal,
        currency: 'INR',
        setup_issues: ['memory_adapter_simplified_quote'],
      };
    },
  };

  // ---------- content ----------
  const content = {
    async getHomepageSections(opts = {}) { checkSignal(opts); return copy(state.content.homepage ?? []); },
    async getArticles(query = {}, opts = {}) {
      checkSignal(opts);
      const all = state.content.articles ?? [];
      const size = 9;
      const pageCount = Math.max(1, Math.ceil(all.length / size));
      const page = Math.min(pageNumber(query?.page), pageCount);
      return copy({ items: all.slice((page - 1) * size, page * size), page, pageCount, total: all.length });
    },
    async getArticleBySlug(slug, opts = {}) {
      checkSignal(opts);
      const a = (state.content.articles ?? []).find((x) => x.slug === slug);
      if (!a) throw new AppError('NOT_FOUND');
      return copy(a);
    },
    async getNavigation(menuKey, opts = {}) { checkSignal(opts); return copy(state.content.navigation?.[menuKey] ?? []); },
    async getPage(slug, opts = {}) {
      checkSignal(opts);
      const p = (state.content.pages ?? []).find((x) => x.slug === slug);
      if (!p) throw new AppError('NOT_FOUND');
      return copy(p);
    },
    async getAnnouncements(opts = {}) { checkSignal(opts); return copy(state.content.announcements ?? []); },
    async getPublicSettings(opts = {}) { checkSignal(opts); return copy(state.content.settings ?? {}); },
    async getBanners(placement, opts = {}) {
      checkSignal(opts);
      return copy((state.content.banners ?? []).filter((b) => !placement || b.placement === placement));
    },
  };

  // ---------- not available yet (same as the Supabase adapter, P2-10 / P2-11) ----------
  const order = {
    async createOrder() { throw pending('Placing an order in the in-memory adapter', 'create-order'); },
    async startPayment() { throw pending('Starting a payment in the in-memory adapter', 'start-payment'); },
    async listMine() { needUser(); return { items: [], page: 1, pageCount: 1, total: 0 }; },
    async getMine() { needUser(); throw new AppError('NOT_FOUND'); },
    async cancel() { throw pending('Cancel order', 'cancel-order'); },
    async track() { throw new AppError('NOT_FOUND'); },
    async lookupGuest() { throw new AppError('NOT_FOUND'); },
    async getForConfirmation() { throw new AppError('NOT_FOUND'); },
  };
  const returns = {
    async getEligibility() { needUser(); return { eligible: false, reason: 'not_available', allowedTypes: [] }; },
    async submit() { throw pending('Submit a return', 'submit-return'); },
    async listMine() { needUser(); return []; },
  };
  const review = {
    async listForProduct() { return { items: [], page: 1, pageCount: 1, total: 0 }; },
    async canReview() { return false; },
    async submit() { throw pending('Submit a review', 'submit-review'); },
    async edit() { throw pending('Edit a review', 'submit-review'); },
  };
  const support = {
    async submit() { throw pending('Send a support request', 'submit-support'); },
    async listMine() { needUser(); return []; },
    async getThread() { throw new AppError('NOT_FOUND'); },
    async reply() { throw pending('Reply to a ticket', 'reply-support'); },
  };

  const repos = { auth, profile, catalog, cart, wishlist, address, pricing, order, returns, review, support, content };
  return { repos, state };
}

/**
 * Plugs a fresh in-memory backend into the registry (tests call this in beforeEach).
 * @returns {{ repos: Record<string, any>, state: any, signInAs: (email?: string) => Promise<any> }}
 */
export function initMemoryBackend(seed, options) {
  const backend = createMemoryBackend(seed, options);
  setRepos(backend.repos);
  /** Creates (if needed) and signs in a test customer. */
  async function signInAs(email = 'test@example.com') {
    await backend.repos.auth.signUp({ email, password: 'password123', fullName: 'Test Customer' });
    return backend.repos.auth.signInWithPassword({ email, password: 'password123' });
  }
  return { ...backend, signInAs };
}

// END OF FILE
