// @path: tests/unit/category-tree.test.js
import { describe, expect, it } from 'vitest';
import { buildTree, canSetParent, moveId, parentChoices, toSortOrders } from '../../src/admin/lib/category-tree.js';

const rows = [
  { id: 'a', name: 'Shirts', parent_id: null, sort_order: 1 },
  { id: 'b', name: 'Trousers', parent_id: null, sort_order: 0 },
  { id: 'c', name: 'Formal', parent_id: 'a', sort_order: 1 },
  { id: 'd', name: 'Casual', parent_id: 'a', sort_order: 0 },
  { id: 'e', name: 'Lost', parent_id: 'zzz', sort_order: 5 },
];

describe('buildTree', () => {
  it('sorts roots and children and keeps orphans visible', () => {
    const tree = buildTree(rows);
    expect(tree.map((r) => r.id)).toEqual(['b', 'a', 'e']);
    expect(tree[1].children.map((c) => c.id)).toEqual(['d', 'c']);
  });
  it('handles empty input', () => {
    expect(buildTree(null)).toEqual([]);
  });
  it('uses another label key', () => {
    const t = buildTree([{ id: '1', label: 'B', parent_id: null }, { id: '2', label: 'A', parent_id: null }], 'label');
    expect(t.map((r) => r.id)).toEqual(['2', '1']);
  });
});

describe('canSetParent', () => {
  it('allows top-level', () => expect(canSetParent(rows, 'c', null).ok).toBe(true));
  it('blocks itself', () => expect(canSetParent(rows, 'a', 'a').ok).toBe(false));
  it('blocks a third level', () => expect(canSetParent(rows, 'b', 'c').ok).toBe(false));
  it('blocks a parent that has children becoming a child', () => expect(canSetParent(rows, 'a', 'b').ok).toBe(false));
  it('allows a childless row under a top-level row', () => expect(canSetParent(rows, 'b', 'a').ok).toBe(true));
  it('blocks a missing parent', () => expect(canSetParent(rows, 'b', 'nope').ok).toBe(false));
  it('allows a new item (no id) under a top-level row', () => expect(canSetParent(rows, undefined, 'a').ok).toBe(true));
});

describe('parentChoices', () => {
  it('lists top-level rows except itself', () => expect(parentChoices(rows, 'b').map((r) => r.id)).toEqual(['a']));
  it('is empty when the item has children', () => expect(parentChoices(rows, 'a')).toEqual([]));
});

describe('moveId and toSortOrders', () => {
  it('moves without changing the input', () => {
    const input = ['a', 'b', 'c'];
    expect(moveId(input, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(input).toEqual(['a', 'b', 'c']);
  });
  it('clamps and ignores bad positions', () => {
    expect(moveId(['a', 'b'], 1, 9)).toEqual(['a', 'b']);
    expect(moveId(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('numbers from 0', () => {
    expect(toSortOrders(['x', 'y'])).toEqual([{ id: 'x', sort_order: 0 }, { id: 'y', sort_order: 1 }]);
  });
});

// END OF FILE
