// @path: tests/e2e/a11y.spec.js
/**
 * Accessibility check with axe (Phase 9, item 016). Opens the main public pages and runs axe (WCAG 2.0/2.1 A and AA rules).
 * - The test FAILS on "serious" and "critical" problems. "minor" and "moderate" ones are printed and attached, not failed.
 * - It places no orders and needs no account. For the product page, set E2E_PRODUCT_SLUG=<slug> (optional).
 * - axe finds roughly a third of accessibility problems. It does NOT replace the keyboard and screen-reader pass:
 *   do that by hand and write both results in docs/LAUNCH_CHECKLIST.md.
 * Run: npm run test:e2e -- a11y
 */
import process from 'node:process';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = [
  ['home', '/'],
  ['shop', '/shop'],
  ['search', '/search?q=shirt'],
  ['cart (empty)', '/cart'],
  ['log in', '/login'],
  ['sign up', '/signup'],
  ['forgot password', '/forgot-password'],
  ['contact', '/contact'],
  ['track order', '/track-order'],
  ['articles', '/articles'],
  ['not found', '/404'],
];
if (process.env.E2E_PRODUCT_SLUG) {
  PAGES.push(['product', `/products/${encodeURIComponent(process.env.E2E_PRODUCT_SLUG)}`]);
}

const BLOCKING = new Set(['serious', 'critical']);

function describe(violation) {
  const where = violation.nodes
    .slice(0, 3)
    .map((node) => node.target.join(' '))
    .join(' | ');
  return `[${violation.impact}] ${violation.id}: ${violation.help} (${violation.nodes.length} place(s); e.g. ${where})`;
}

for (const [name, path] of PAGES) {
  test(`axe: ${name} (${path})`, async ({ page }, testInfo) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => {}); // pages that keep a connection open still get checked
    await expect(page.locator('main, #app, body').first()).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();

    const lines = results.violations.map(describe);
    await testInfo.attach(`axe-${name}.txt`, {
      body: lines.length ? lines.join('\n') : 'No violations found.',
      contentType: 'text/plain',
    });
    if (lines.length) console.log(`\naxe ${name} (${path}):\n  ${lines.join('\n  ')}`);

    const blocking = results.violations.filter((v) => BLOCKING.has(v.impact));
    expect(blocking.map(describe), 'serious or critical accessibility problems').toEqual([]);
  });
}

// END OF FILE
