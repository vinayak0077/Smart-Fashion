/**
 * Catalog contract (PLAN_P2 file 036).
 * The same checks run against every adapter that can be started here. Today: the in-memory adapter.
 * To run them against Supabase later, add an entry to ADAPTERS whose `start()` plugs in the Supabase
 * repositories on a database that holds the sample catalogue (see DECISIONS_LOG P2-19).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { initMemoryBackend, sampleCatalog, uid } from '../../src/adapters/memory/index.js';
import { getRepos, resetRepos } from '../../src/repositories/registry.js';

const ADAPTERS = [
  { name: 'in-memory', start: () => initMemoryBackend(sampleCatalog()) },
];

describe.each(ADAPTERS)('CatalogRepository contract: $name', ({ start }) => {
  let catalog;
  beforeEach(() => {
    resetRepos();
    start();
    catalog = getRepos().catalog;
  });

  it('getProductBySlug returns a product with variants and money in whole paise', async () => {
    const p = await catalog.getProductBySlug('linen-shirt');
    expect(p.slug).toBe('linen-shirt');
    expect(p.variants.length).toBeGreaterThan(0);
    for (const v of p.variants) expect(Number.isInteger(v.price_minor)).toBe(true);
    expect(Number.isInteger(p.price_minor)).toBe(true);
  });

  it('getProductBySlug throws NOT_FOUND for an unknown slug', async () => {
    await expect(catalog.getProductBySlug('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('listProducts pages the result and reports total and pageCount', async () => {
    const r = await catalog.listProducts({});
    expect(r.total).toBe(5);
    expect(r.page).toBe(1);
    expect(r.pageCount).toBe(1);
    expect(r.items).toHaveLength(5);
  });

  it('listProducts: a page number beyond the last page returns the last page', async () => {
    const r = await catalog.listProducts({ page: 99 });
    expect(r.page).toBe(r.pageCount);
  });

  it('listProducts sorts by price both ways', async () => {
    const up = (await catalog.listProducts({ sort: 'price_asc' })).items.map((i) => i.price_minor);
    const down = (await catalog.listProducts({ sort: 'price_desc' })).items.map((i) => i.price_minor);
    expect(up).toEqual([...up].sort((a, b) => a - b));
    expect(down).toEqual([...down].sort((a, b) => b - a));
  });

  it('listProducts: a parent category includes its child categories', async () => {
    const r = await catalog.listProducts({ filters: { category: 'shirts' } });
    expect(r.items.map((i) => i.slug).sort()).toEqual(['linen-shirt', 'oxford-shirt', 'sold-out-tee']);
  });

  it('listProducts: unknown category gives an empty page, not an error', async () => {
    const r = await catalog.listProducts({ filters: { category: 'does-not-exist' } });
    expect(r.items).toEqual([]);
    expect(r.total).toBe(0);
    expect(r.pageCount).toBe(1);
  });

  it('listProducts filters by price range and in-stock', async () => {
    const range = await catalog.listProducts({ filters: { priceMin: 100000, priceMax: 150000 } });
    for (const i of range.items) {
      expect(i.price_minor).toBeGreaterThanOrEqual(100000);
      expect(i.price_minor).toBeLessThanOrEqual(150000);
    }
    const stocked = await catalog.listProducts({ filters: { inStock: true } });
    expect(stocked.items.every((i) => i.in_stock)).toBe(true);
    expect(stocked.items.map((i) => i.slug)).not.toContain('sold-out-tee');
  });

  it('listProducts filters by size and colour', async () => {
    const size = await catalog.listProducts({ filters: { size: ['32'] } });
    expect(size.items.map((i) => i.slug).sort()).toEqual(['blue-jeans', 'sale-chinos']);
    const colour = await catalog.listProducts({ filters: { color: ['black'] } });
    expect(colour.items.map((i) => i.slug)).toEqual(['sold-out-tee']);
  });

  it('listProducts: collections (manual, sale, unknown)', async () => {
    const manual = await catalog.listProducts({ filters: { collection: 'summer' } });
    expect(manual.items.map((i) => i.slug).sort()).toEqual(['blue-jeans', 'linen-shirt']);
    const sale = await catalog.listProducts({ filters: { collection: 'sale' } });
    expect(sale.items.map((i) => i.slug)).toEqual(['sale-chinos']);
    expect(sale.items[0].badges).toContain('sale');
    const none = await catalog.listProducts({ filters: { collection: 'missing' } });
    expect(none.total).toBe(0);
  });

  it('search finds by name, ignores case, and returns nothing for empty text', async () => {
    expect((await catalog.search('OXFORD')).items.map((i) => i.slug)).toEqual(['oxford-shirt']);
    expect(await catalog.search('   ')).toEqual({ items: [], total: 0 });
    expect((await catalog.search('zzzz')).total).toBe(0);
  });

  it('search does not treat wildcard characters as special', async () => {
    expect((await catalog.search('%')).total).toBe(0);
    expect((await catalog.search('*,()')).total).toBe(0);
  });

  it('getRelated never returns the product itself', async () => {
    const related = await catalog.getRelated(uid(2));
    expect(related.map((r) => r.id)).not.toContain(uid(2));
    expect(related.map((r) => r.slug)).toContain('linen-shirt');
    expect(await catalog.getRelated('')).toEqual([]);
  });

  it('getAvailability answers for every id asked, 0 for unknown or sold-out variants', async () => {
    const r = await catalog.getAvailability([uid(11), uid(22), uid(9999)]);
    expect(r[uid(11)]).toEqual({ available: 5 });
    expect(r[uid(22)]).toEqual({ available: 0 });
    expect(r[uid(9999)]).toEqual({ available: 0 });
  });

  it('getSummariesByIds keeps the order given and leaves out unknown ids', async () => {
    const r = await catalog.getSummariesByIds([uid(3), uid(404), uid(1)]);
    expect(r.map((i) => i.id)).toEqual([uid(3), uid(1)]);
  });

  it('categories and collections: list, get by slug, NOT_FOUND', async () => {
    expect((await catalog.listCategories()).length).toBe(3);
    expect((await catalog.getCategoryBySlug('jeans')).slug).toBe('jeans');
    await expect(catalog.getCategoryBySlug('x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await catalog.listCollections()).length).toBe(3);
    expect((await catalog.getCollectionBySlug('summer')).slug).toBe('summer');
    await expect(catalog.getCollectionBySlug('')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a cancelled request throws an error marked aborted', async () => {
    const c = new AbortController();
    c.abort();
    await expect(catalog.listProducts({}, { signal: c.signal })).rejects.toMatchObject({ details: { aborted: true } });
  });
});

// END OF FILE
