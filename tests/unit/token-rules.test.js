import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { findViolations, scanProject } from '../../scripts/check-tokens.mjs';
import {
  parseColor,
  contrastRatio,
  evaluatePairs,
  REQUIRED_PAIRS,
  heroTextHeadroom,
} from '../../scripts/check-contrast.mjs';
import { loadTokens, parseTokens, resolveToken } from '../../scripts/tokens-parser.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const rules = (file, code) => findViolations(file, code).map((v) => v.rule);

describe('lint:tokens (no raw colours or magic sizes outside tokens.css)', () => {
  it('the real project has zero violations', () => {
    const { files, violations } = scanProject(root);
    expect(files.length).toBeGreaterThan(30);
    expect(violations).toEqual([]);
  });
  it('catches hex colours in CSS', () => {
    expect(rules('src/styles/components/x.css', '.a {\n  color: #fff;\n}')).toEqual(['hex-color']);
    expect(rules('src/styles/x.css', '.a { background: #FAF8F5 }')).toEqual(['hex-color']);
    expect(rules('src/styles/x.css', '.a {\n  --x: #12345678;\n}')).toEqual(['hex-color']);
  });
  it('catches colour functions and colour names', () => {
    expect(rules('src/styles/x.css', '.a {\n  color: rgb(1 2 3);\n}')).toEqual(['color-function']);
    expect(rules('src/styles/x.css', '.a {\n  box-shadow: 0 0 1px rgba(0,0,0,.2);\n}')).toContain(
      'color-function'
    );
    expect(rules('src/styles/x.css', '.a {\n  color: white;\n}')).toEqual(['color-name']);
    expect(rules('src/styles/x.css', '.a {\n  border: 1px solid black;\n}')).toEqual([
      'color-name',
    ]);
  });
  it('catches magic pixel sizes but allows 0, 1px, 2px, rem, tokens and media queries', () => {
    expect(rules('src/styles/x.css', '.a {\n  padding: 13px;\n}')).toEqual(['magic-pixel-size']);
    expect(rules('src/styles/x.css', '.a {\n  width: 44px;\n}')).toEqual(['magic-pixel-size']);
    expect(
      rules(
        'src/styles/x.css',
        '.a {\n  border: 1px solid var(--color-border);\n  outline: 2px solid var(--color-focus-ring);\n  margin: 0px;\n}'
      )
    ).toEqual([]);
    expect(
      rules(
        'src/styles/x.css',
        '@media (min-width: 768px) {\n  .a { color: var(--color-text); }\n}'
      )
    ).toEqual([]);
    expect(rules('src/styles/x.css', '.a {\n  padding: var(--space-4) 2.75rem;\n}')).toEqual([]);
  });
  it('ignores comments, selectors and the tokens file itself', () => {
    expect(
      rules(
        'src/styles/x.css',
        '/* color: #fff; padding: 13px; */\n#abc:hover,\n#face {\n  color: var(--color-text);\n}'
      )
    ).toEqual([]);
    expect(rules('src/styles/tokens.css', ':root { --a: #fff; }')).toEqual([]);
  });
  it('catches colours written in JS and HTML, but not in-page anchors', () => {
    expect(rules('src/pages/x.js', "el.style.color = '#ff0000';")).toEqual(['hex-color']);
    expect(rules('src/pages/x.js', "const s = 'color: #fff';")).toEqual(['hex-color']);
    expect(rules('src/pages/x.js', "const c = 'rgb(1, 2, 3)';")).toEqual(['color-function']);
    expect(rules('shop.html', '<meta name="theme-color" content="#FAF8F5" />')).toEqual([
      'hex-color',
    ]); // must use %THEME_COLOR%
    expect(rules('shop.html', '<meta name="theme-color" content="%THEME_COLOR%" />')).toEqual([]);
    expect(rules('shop.html', '<a href="#main">Skip</a><a href="#face">x</a>')).toEqual([]);
    expect(rules('shop.html', '<!-- color: #fff -->')).toEqual([]);
  });
  it('reports file, line and rule', () => {
    expect(findViolations('src/a.css', '.a {\n  padding: 13px;\n}')[0]).toMatchObject({
      file: 'src/a.css',
      line: 2,
      rule: 'magic-pixel-size',
    });
  });
});

describe('check:contrast', () => {
  const tokens = loadTokens(`${root}src/styles/tokens.css`);
  it('computes known WCAG ratios', () => {
    expect(contrastRatio(parseColor('#000'), parseColor('#fff'))).toBeCloseTo(21, 5);
    expect(contrastRatio(parseColor('#fff'), parseColor('#fff'))).toBeCloseTo(1, 5);
    expect(contrastRatio(parseColor('#777777'), parseColor('#ffffff'))).toBeCloseTo(4.48, 2); // well-known borderline grey
  });
  it('reads colours in every format tokens.css uses', () => {
    expect(parseColor('rgb(17 17 17 / 0.40)')).toEqual({ r: 17, g: 17, b: 17, a: 0.4 });
    expect(parseColor('#FAF8F5')).toEqual({ r: 250, g: 248, b: 245, a: 1 });
    expect(() => parseColor('hotpink')).toThrow();
  });
  it('resolves var() chains through to the palette', () => {
    expect(resolveToken('--color-bg', tokens)).toBe('#FAF8F5');
    expect(resolveToken('--color-accent', tokens)).toBe('#2B4A6F');
  });
  it('all 9 required PART 2.5 pairs pass with the default palette', () => {
    const results = evaluatePairs(REQUIRED_PAIRS, tokens);
    expect(results).toHaveLength(9);
    for (const r of results)
      expect(r.pass, `${r.fg} on ${r.bg} = ${r.ratio.toFixed(2)}`).toBe(true);
  });
  it('FAILS when a palette change breaks a pair (the script really checks)', () => {
    const broken = parseTokens(
      ':root { --palette-paper: #FFFFFF; --palette-ink: #CCCCCC; --color-bg: var(--palette-paper); --color-text: var(--palette-ink); }'
    );
    const r = evaluatePairs(
      [{ fg: '--color-text', bg: '--color-bg', min: 4.5, note: 'x' }],
      broken
    )[0];
    expect(r.pass).toBe(false);
  });
  it('reports hero-text headroom without pretending to verify the real photo', () => {
    const hero = heroTextHeadroom(tokens);
    expect(hero.scrimAlpha).toBeCloseTo(0.4, 5);
    expect(hero.ratioOverWhitePhoto).toBeLessThan(4.5);
    expect(hero.maxGreyLevel).toBeGreaterThan(100);
    expect(hero.maxGreyLevel).toBeLessThan(255);
  });
});
