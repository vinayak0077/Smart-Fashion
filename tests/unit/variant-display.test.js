/**
 * productService.getVariantDisplay (PLAN_P4 file 013b): slug + picture for cart lines.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { initMemoryBackend, sampleCatalog, uid } from '../../src/adapters/memory/index.js';
import { resetRepos } from '../../src/repositories/registry.js';
import { productService } from '../../src/services/product-service.js';

beforeEach(() => {
  resetRepos();
  initMemoryBackend(sampleCatalog());
});

describe('getVariantDisplay', () => {
  it('returns the product slug for each known variant', async () => {
    const out = await productService.getVariantDisplay([uid(11), uid(21)]);
    expect(out[uid(11)].slug).toBe('linen-shirt');
    expect(out[uid(21)].slug).toBe('blue-jeans');
  });

  it('leaves unknown variants out', async () => {
    const out = await productService.getVariantDisplay([uid(11), uid(999)]);
    expect(Object.keys(out)).toEqual([uid(11)]);
  });

  it('returns {} for empty or bad input without asking the repository', async () => {
    expect(await productService.getVariantDisplay([])).toEqual({});
    expect(await productService.getVariantDisplay(null)).toEqual({});
    expect(await productService.getVariantDisplay(['', 5])).toEqual({});
  });

  it('gives each variant an image_url key (null when the product has no picture)', async () => {
    const out = await productService.getVariantDisplay([uid(11)]);
    expect(out[uid(11)]).toHaveProperty('image_url', null);
  });
});

// END OF FILE
