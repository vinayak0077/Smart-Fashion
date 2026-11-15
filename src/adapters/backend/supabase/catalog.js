/**
 * CatalogRepository (CONTRACTS section 5) on Supabase.
 *
 * Visitors read through the public RLS policies, so only published, visible products come back.
 * Prices and the in-stock flag come from the SQL functions storefront_pricing, storefront_variant_prices
 * and get_availability (migration 20261031003100); this file never works out a price itself.
 *
 * Filter options for the filter panel come from getFilterOptions (D28).
 * Filtering, sorting and paging in listProducts happen here on at most CANDIDATE_CAP products
 * (DECISIONS_LOG P2-3). Image paths become public URLs here (P2-4).
 */
import { getClient } from './client.js';
import { unwrap, toAppError } from './errors.js';
import { AppError } from '../../../core/errors.js';

export const PAGE_SIZE = 12;
const CANDIDATE_CAP = 500;
const IN_CHUNK = 100;
const RPC_CHUNK = 200;
const NEW_DAYS = 30;
const RELATED_MAX = 8;
const PRODUCT_BUCKET = 'product-images';
const CONTENT_BUCKET = 'content-images';

const isSet = (v) => v !== null && v !== undefined;

const SUMMARY_COLUMNS = 'id, slug, name, rating_avg, rating_count, created_at, product_images(path_480, color_id, sort_order)';

/** @param {string} bucket @param {string|null|undefined} path */
function publicUrl(bucket, path) {
  if (!path) return null;
  return getClient().storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

/**
 * Runs one Supabase query and returns its data, or throws an AppError.
 * @param {any} builder
 * @param {AbortSignal} [signal]
 * @param {'maybe'|undefined} [mode]
 */
async function run(builder, signal, mode) {
  try {
    let b = signal ? builder.abortSignal(signal) : builder;
    if (mode === 'maybe') b = b.maybeSingle();
    return unwrap(await b);
  } catch (err) {
    throw toAppError(err);
  }
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function intersect(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  return new Set([...a].filter((x) => b.has(x)));
}

function cleanSearch(q) {
  return String(q ?? '').replace(/[%_*,()\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function pageNumber(page) {
  const n = Number(page);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** @param {string[]} ids @param {AbortSignal} [signal] @returns {Promise<Map<string, any>>} */
async function fetchPricing(ids, signal) {
  const map = new Map();
  for (const part of chunk(ids, RPC_CHUNK)) {
    const rows = await run(getClient().rpc('storefront_pricing', { p_product_ids: part }), signal);
    for (const r of rows ?? []) map.set(r.product_id, r);
  }
  return map;
}

/** @param {string[]} ids @param {AbortSignal} [signal] */
async function fetchProductRows(ids, signal) {
  const rows = [];
  for (const part of chunk(ids, IN_CHUNK)) {
    const data = await run(getClient().from('products').select(SUMMARY_COLUMNS).in('id', part), signal);
    rows.push(...(data ?? []));
  }
  return rows;
}

function toSummary(row, pricing, now) {
  const images = [...(row.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  const badges = [];
  if (isSet(pricing.compare_at_minor)) badges.push('sale');
  if (now - Date.parse(row.created_at) < NEW_DAYS * 86400000) badges.push('new');
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    image_url: images[0] ? publicUrl(PRODUCT_BUCKET, images[0].path_480) : null,
    price_minor: Number(pricing.price_minor),
    compare_at_minor: isSet(pricing.compare_at_minor) ? Number(pricing.compare_at_minor) : null,
    in_stock: Boolean(pricing.in_stock),
    badges,
    rating_avg: isSet(row.rating_avg) ? Number(row.rating_avg) : null,
    rating_count: row.rating_count ?? 0,
  };
}

/** Turns product rows into entries with summaries; rows with no price row (not visible) are dropped. */
async function buildEntries(rows, signal) {
  const pricing = await fetchPricing(rows.map((r) => r.id), signal);
  const now = Date.now();
  const out = [];
  for (const row of rows) {
    const p = pricing.get(row.id);
    if (!p) continue;
    out.push({ s: toSummary(row, p, now), created: Date.parse(row.created_at), order: 0 });
  }
  return out;
}

function sortEntries(entries, sort) {
  const byNewest = (a, b) => b.created - a.created;
  const list = [...entries];
  if (sort === 'price_asc') list.sort((a, b) => a.s.price_minor - b.s.price_minor || byNewest(a, b));
  else if (sort === 'price_desc') list.sort((a, b) => b.s.price_minor - a.s.price_minor || byNewest(a, b));
  else if (sort === 'rating') {
    list.sort((a, b) => (b.s.rating_avg ?? -1) - (a.s.rating_avg ?? -1) || b.s.rating_count - a.s.rating_count || byNewest(a, b));
  } else if (sort === 'featured') list.sort((a, b) => a.order - b.order || byNewest(a, b));
  else list.sort(byNewest);
  return list;
}

/** Product ids that match category / collection / size / color filters. null means "no id restriction". */
async function resolveFilters(filters, signal) {
  const client = getClient();
  let ids = null;
  let collection = null;
  const order = new Map();

  if (filters.category) {
    const cat = await run(client.from('categories').select('id').eq('slug', String(filters.category)), signal, 'maybe');
    if (!cat) return { ids: new Set(), collection, order };
    const kids = await run(client.from('categories').select('id').eq('parent_id', cat.id), signal);
    const catIds = [cat.id, ...(kids ?? []).map((k) => k.id)];
    const links = await run(client.from('product_categories').select('product_id').in('category_id', catIds), signal);
    ids = intersect(ids, new Set((links ?? []).map((l) => l.product_id)));
  }

  if (filters.collection) {
    collection = await run(client.from('collections').select('id, type').eq('slug', String(filters.collection)), signal, 'maybe');
    if (!collection) return { ids: new Set(), collection, order };
    if (collection.type === 'manual') {
      const links = await run(
        client.from('collection_products').select('product_id, sort_order').eq('collection_id', collection.id),
        signal,
      );
      for (const l of links ?? []) order.set(l.product_id, l.sort_order);
      ids = intersect(ids, new Set(order.keys()));
    }
  }

  const sizes = Array.isArray(filters.size) ? filters.size.filter(Boolean) : [];
  if (sizes.length) {
    const rows = await run(client.from('product_variants').select('product_id').in('size', sizes), signal);
    ids = intersect(ids, new Set((rows ?? []).map((r) => r.product_id)));
  }

  const colors = Array.isArray(filters.color) ? filters.color.filter(Boolean) : [];
  if (colors.length) {
    const rows = await run(client.from('product_colors').select('product_id').in('slug', colors), signal);
    ids = intersect(ids, new Set((rows ?? []).map((r) => r.product_id)));
  }

  const fits = Array.isArray(filters.fit) ? filters.fit.filter(Boolean) : [];
  if (fits.length) {
    const rows = await run(client.from('products').select('id').in('fit', fits), signal);
    ids = intersect(ids, new Set((rows ?? []).map((r) => r.id)));
  }

  return { ids, collection, order };
}

function paginate(entries, page) {
  const total = entries.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(pageNumber(page), pageCount);
  const start = (current - 1) * PAGE_SIZE;
  return { items: entries.slice(start, start + PAGE_SIZE).map((e) => e.s), page: current, pageCount, total };
}

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', 'FREE', 'ONE SIZE'];

/** Letter sizes in their natural order, then numbers, then anything else A-Z. */
function compareSizes(a, b) {
  const ia = SIZE_ORDER.indexOf(String(a).toUpperCase());
  const ib = SIZE_ORDER.indexOf(String(b).toUpperCase());
  if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return String(a).localeCompare(String(b));
}

/** Rows of { id, fit, created_at } for the given product ids, or for all visible products when ids is null. */
async function fetchFitRows(ids, signal) {
  if (ids === null) {
    return (await run(getClient().from('products').select('id, fit, created_at').order('created_at', { ascending: false }).limit(CANDIDATE_CAP), signal)) ?? [];
  }
  const rows = [];
  for (const part of chunk([...ids].slice(0, CANDIDATE_CAP), IN_CHUNK)) {
    const data = await run(getClient().from('products').select('id, fit, created_at').in('id', part), signal);
    rows.push(...(data ?? []));
  }
  return rows;
}

function toCategory(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    parent_id: row.parent_id ?? null,
    image_url: publicUrl(CONTENT_BUCKET, row.image_path),
    sort_order: row.sort_order ?? 0,
    description: row.description ?? null,
  };
}

function toCollection(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description ?? null,
    image_url: publicUrl(CONTENT_BUCKET, row.image_path),
    type: row.type,
  };
}

/** @returns {import('../../../repositories/types.js').CatalogRepository} */
export function createCatalogRepository() {
  const client = () => getClient();

  return {
    async getProductBySlug(slug, opts = {}) {
      if (typeof slug !== 'string' || !slug) throw new AppError('NOT_FOUND');
      const { signal } = opts;
      const row = await run(
        client()
          .from('products')
          .select(
            'id, slug, name, short_description, description_md, rating_avg, rating_count, created_at, fit, fabric, care, size_guide_id, meta_title, meta_description, version',
          )
          .eq('slug', slug),
        signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');

      const [colors, images, variants, cats, pricing, variantPrices, guide] = await Promise.all([
        run(client().from('product_colors').select('id, slug, name, swatch_hex, sort_order').eq('product_id', row.id).order('sort_order'), signal),
        run(client().from('product_images').select('path_480, path_960, path_1600, width, height, alt_text, color_id, sort_order').eq('product_id', row.id).order('sort_order'), signal),
        run(client().from('product_variants').select('id, sku, size, color_id, sort_order').eq('product_id', row.id).order('sort_order'), signal),
        run(client().from('product_categories').select('categories(slug)').eq('product_id', row.id), signal),
        fetchPricing([row.id], signal),
        run(client().rpc('storefront_variant_prices', { p_product_id: row.id }), signal),
        row.size_guide_id
          ? run(client().from('size_guides').select('name, description, chart').eq('id', row.size_guide_id), signal, 'maybe')
          : Promise.resolve(null),
      ]);

      const p = pricing.get(row.id);
      if (!p) throw new AppError('NOT_FOUND');
      const summary = toSummary({ ...row, product_images: images }, p, Date.now());

      const colorById = new Map((colors ?? []).map((c) => [c.id, c]));
      const priceByVariant = new Map((variantPrices ?? []).map((v) => [v.variant_id, v]));
      const firstImageByColor = new Map();
      for (const img of images ?? []) {
        if (img.color_id && !firstImageByColor.has(img.color_id)) firstImageByColor.set(img.color_id, img);
      }

      const mappedVariants = [];
      for (const v of variants ?? []) {
        const price = priceByVariant.get(v.id);
        if (!price) continue;
        const color = colorById.get(v.color_id);
        const img = firstImageByColor.get(v.color_id);
        mappedVariants.push({
          id: v.id,
          sku: v.sku,
          color: color?.name ?? '',
          color_slug: color?.slug ?? '',
          color_hex: color?.swatch_hex ?? null,
          size: v.size,
          price_minor: Number(price.price_minor),
          compare_at_minor: isSet(price.compare_at_minor) ? Number(price.compare_at_minor) : null,
          image_url: img ? publicUrl(PRODUCT_BUCKET, img.path_960) : null,
        });
      }

      return {
        ...summary,
        short_description: row.short_description ?? null,
        description_md: row.description_md ?? '',
        variants: mappedVariants,
        colors: (colors ?? []).map((c) => ({ id: c.id, slug: c.slug, name: c.name, swatch_hex: c.swatch_hex ?? null })),
        images: (images ?? []).map((i) => ({
          url: publicUrl(PRODUCT_BUCKET, i.path_960),
          url_480: publicUrl(PRODUCT_BUCKET, i.path_480),
          url_1600: publicUrl(PRODUCT_BUCKET, i.path_1600),
          width: i.width,
          height: i.height,
          alt: i.alt_text,
          color_slug: i.color_id ? colorById.get(i.color_id)?.slug ?? null : null,
        })),
        category_slugs: (cats ?? []).map((c) => c.categories?.slug).filter(Boolean),
        fit: row.fit ?? null,
        fabric: row.fabric ?? undefined,
        care: row.care ?? undefined,
        size_guide: guide ? { name: guide.name, description: guide.description ?? null, chart: guide.chart ?? {} } : null,
        meta_title: row.meta_title ?? null,
        meta_description: row.meta_description ?? null,
        version: row.version,
      };
    },

    async listProducts(query = {}, opts = {}) {
      const { filters = {}, sort = 'featured', page = 1 } = query ?? {};
      const { signal } = opts;
      const { ids, collection, order } = await resolveFilters(filters, signal);

      let rows;
      if (ids === null) {
        rows = await run(
          client().from('products').select(SUMMARY_COLUMNS).order('created_at', { ascending: false }).limit(CANDIDATE_CAP),
          signal,
        );
      } else {
        rows = await fetchProductRows([...ids].slice(0, CANDIDATE_CAP), signal);
      }

      let entries = await buildEntries(rows ?? [], signal);
      for (const e of entries) e.order = order.get(e.s.id) ?? 1e9;

      if (collection?.type === 'auto_sale') entries = entries.filter((e) => isSet(e.s.compare_at_minor));
      if (collection?.type === 'auto_new') entries = sortEntries(entries, 'newest').slice(0, 24);

      const { priceMin, priceMax, inStock } = filters;
      if (Number.isFinite(priceMin)) entries = entries.filter((e) => e.s.price_minor >= priceMin);
      if (Number.isFinite(priceMax)) entries = entries.filter((e) => e.s.price_minor <= priceMax);
      if (inStock) entries = entries.filter((e) => e.s.in_stock);

      return paginate(sortEntries(entries, sort), page);
    },

    async search(q, opts = {}) {
      const { page = 1, signal } = opts;
      const text = cleanSearch(q);
      if (!text) return { items: [], total: 0 };
      const rows = await run(
        client()
          .from('products')
          .select(SUMMARY_COLUMNS)
          .or(`name.ilike.*${text}*,short_description.ilike.*${text}*`)
          .order('created_at', { ascending: false })
          .limit(CANDIDATE_CAP),
        signal,
      );
      const entries = sortEntries(await buildEntries(rows ?? [], signal), 'newest');
      const { items, total } = paginate(entries, page);
      return { items, total };
    },

    async getRelated(productId, opts = {}) {
      const { signal } = opts;
      if (!productId) return [];
      const links = await run(
        client().from('related_products').select('related_product_id, sort_order').eq('product_id', productId).order('sort_order').limit(RELATED_MAX),
        signal,
      );
      const ids = (links ?? []).map((l) => l.related_product_id);

      if (ids.length < RELATED_MAX) {
        const mine = await run(client().from('product_categories').select('category_id').eq('product_id', productId), signal);
        const catIds = (mine ?? []).map((m) => m.category_id);
        if (catIds.length) {
          const same = await run(client().from('product_categories').select('product_id').in('category_id', catIds).limit(60), signal);
          for (const s of same ?? []) {
            if (ids.length >= RELATED_MAX) break;
            if (s.product_id !== productId && !ids.includes(s.product_id)) ids.push(s.product_id);
          }
        }
      }
      if (!ids.length) return [];

      const entries = await buildEntries(await fetchProductRows(ids, signal), signal);
      const position = new Map(ids.map((id, i) => [id, i]));
      entries.sort((a, b) => position.get(a.s.id) - position.get(b.s.id));
      return entries.map((e) => e.s);
    },

    /**
     * What the filter panel can offer for a category or collection (or the whole shop when scope is empty).
     * Only values that exist on visible products are returned. Same 500-product cap as listProducts.
     * @param {{ category?: string, collection?: string }} [scope]
     * @param {{ signal?: AbortSignal }} [opts]
     * @returns {Promise<{ sizes: string[], colors: { slug: string, name: string, swatch_hex: string|null }[], fits: string[], priceMin: number|null, priceMax: number|null }>}
     */
    async getFilterOptions(scope = {}, opts = {}) {
      const { signal } = opts;
      const empty = { sizes: [], colors: [], fits: [], priceMin: null, priceMax: null };
      const { ids, collection } = await resolveFilters({ category: scope?.category, collection: scope?.collection }, signal);
      if (ids !== null && ids.size === 0) return empty;

      let rows = await fetchFitRows(ids, signal);
      const pricing = await fetchPricing(rows.map((r) => r.id), signal);
      rows = rows.filter((r) => pricing.has(r.id));
      if (collection?.type === 'auto_sale') rows = rows.filter((r) => isSet(pricing.get(r.id).compare_at_minor));
      if (collection?.type === 'auto_new') {
        rows = [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 24);
      }
      if (!rows.length) return empty;

      const productIds = rows.map((r) => r.id);
      const sizeSet = new Set();
      const colorMap = new Map();
      for (const part of chunk(productIds, IN_CHUNK)) {
        const [variants, colors] = await Promise.all([
          run(client().from('product_variants').select('size').in('product_id', part), signal),
          run(client().from('product_colors').select('slug, name, swatch_hex, sort_order').in('product_id', part).order('sort_order'), signal),
        ]);
        for (const v of variants ?? []) if (v.size) sizeSet.add(String(v.size));
        for (const c of colors ?? []) {
          if (c.slug && !colorMap.has(c.slug)) colorMap.set(c.slug, { slug: c.slug, name: c.name, swatch_hex: c.swatch_hex ?? null });
        }
      }

      const prices = rows.map((r) => Number(pricing.get(r.id).price_minor)).filter(Number.isFinite);
      const fits = [...new Set(rows.map((r) => r.fit).filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b));
      return {
        sizes: [...sizeSet].sort(compareSizes),
        colors: [...colorMap.values()],
        fits,
        priceMin: prices.length ? Math.min(...prices) : null,
        priceMax: prices.length ? Math.max(...prices) : null,
      };
    },

    /** Product cards for a list of product ids, in the order given. Hidden or missing products are left out. */
    async getSummariesByIds(productIds, opts = {}) {
      const ids = [...new Set((productIds ?? []).filter(Boolean))].slice(0, CANDIDATE_CAP);
      if (!ids.length) return [];
      const entries = await buildEntries(await fetchProductRows(ids, opts.signal), opts.signal);
      const position = new Map(ids.map((id, i) => [id, i]));
      entries.sort((a, b) => position.get(a.s.id) - position.get(b.s.id));
      return entries.map((e) => e.s);
    },

    /**
     * Picture and page link for cart lines: { [variantId]: { image_url, slug } }.
     * Uses the picture of the variant's colour, else the product's first picture. Hidden products are left out.
     */
    async getVariantDisplay(variantIds, opts = {}) {
      const { signal } = opts;
      const unique = [...new Set((variantIds ?? []).filter(Boolean))].slice(0, CANDIDATE_CAP);
      /** @type {Record<string, { image_url: string|null, slug: string }>} */
      const result = {};
      if (!unique.length) return result;

      const variants = [];
      for (const part of chunk(unique, IN_CHUNK)) {
        variants.push(...((await run(client().from('product_variants').select('id, product_id, color_id').in('id', part), signal)) ?? []));
      }
      const productIds = [...new Set(variants.map((v) => v.product_id))];
      const slugById = new Map();
      const imagesByProduct = new Map();
      for (const part of chunk(productIds, IN_CHUNK)) {
        const [products, images] = await Promise.all([
          run(client().from('products').select('id, slug').in('id', part), signal),
          run(client().from('product_images').select('product_id, color_id, path_480, sort_order').in('product_id', part).order('sort_order'), signal),
        ]);
        for (const p of products ?? []) slugById.set(p.id, p.slug);
        for (const img of images ?? []) {
          if (!imagesByProduct.has(img.product_id)) imagesByProduct.set(img.product_id, []);
          imagesByProduct.get(img.product_id).push(img);
        }
      }
      for (const v of variants) {
        const slug = slugById.get(v.product_id);
        if (!slug) continue;
        const images = imagesByProduct.get(v.product_id) ?? [];
        const best = images.find((i) => i.color_id && i.color_id === v.color_id) ?? images[0];
        result[v.id] = { image_url: best ? publicUrl(PRODUCT_BUCKET, best.path_480) : null, slug };
      }
      return result;
    },

    async getAvailability(variantIds, opts = {}) {
      const unique = [...new Set((variantIds ?? []).filter(Boolean))];
      /** @type {Record<string, { available: number }>} */
      const result = Object.fromEntries(unique.map((id) => [id, { available: 0 }]));
      for (const part of chunk(unique, RPC_CHUNK)) {
        const rows = await run(client().rpc('get_availability', { p_variant_ids: part }), opts.signal);
        for (const r of rows ?? []) result[r.variant_id] = { available: Number(r.available) };
      }
      return result;
    },

    async listCategories(opts = {}) {
      const rows = await run(
        client().from('categories').select('id, slug, name, parent_id, description, image_path, sort_order').order('sort_order').order('name'),
        opts.signal,
      );
      return (rows ?? []).map(toCategory);
    },

    async getCategoryBySlug(slug, opts = {}) {
      if (typeof slug !== 'string' || !slug) throw new AppError('NOT_FOUND');
      const row = await run(
        client().from('categories').select('id, slug, name, parent_id, description, image_path, sort_order').eq('slug', slug),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');
      return toCategory(row);
    },

    async listCollections(opts = {}) {
      const rows = await run(
        client().from('collections').select('id, slug, name, description, image_path, type, sort_order').order('sort_order').order('name'),
        opts.signal,
      );
      return (rows ?? []).map(toCollection);
    },

    async getCollectionBySlug(slug, opts = {}) {
      if (typeof slug !== 'string' || !slug) throw new AppError('NOT_FOUND');
      const row = await run(
        client().from('collections').select('id, slug, name, description, image_path, type').eq('slug', slug),
        opts.signal,
        'maybe',
      );
      if (!row) throw new AppError('NOT_FOUND');
      return toCollection(row);
    },
  };
}

// END OF FILE
