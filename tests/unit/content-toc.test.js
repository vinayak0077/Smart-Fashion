import { describe, it, expect } from 'vitest';
import { slugifyHeading, extractHeadings, tableOfContents, lastUpdatedText } from '../../src/pages/lib/content-toc.js';

const MD = ['# Title', '## Shipping', 'text', '### Costs', '## Shipping', '```', '## not a heading', '```', '## Returns ##'].join('\n');

describe('extractHeadings', () => {
  it('reads ## and ### headings, skips code fences, numbers repeats', () => {
    expect(extractHeadings(MD)).toEqual([
      { level: 2, text: 'Shipping', id: 'shipping' },
      { level: 3, text: 'Costs', id: 'costs' },
      { level: 2, text: 'Shipping', id: 'shipping-2' },
      { level: 2, text: 'Returns', id: 'returns' },
    ]);
  });
});

describe('tableOfContents', () => {
  it('is empty for short pages', () => {
    expect(tableOfContents('## One\n## Two')).toEqual([]);
    expect(tableOfContents(MD).length).toBe(4);
  });
});

describe('slugifyHeading', () => {
  it('makes a safe id', () => {
    expect(slugifyHeading('Returns & Refunds (India)!')).toBe('returns-refunds-india');
    expect(slugifyHeading('???')).toBe('section');
  });
});

describe('lastUpdatedText', () => {
  it('formats the date', () => {
    expect(lastUpdatedText('2026-11-06T10:00:00Z')).toBe('Last updated 6 November 2026');
    expect(lastUpdatedText('nope')).toBe('');
  });
});
