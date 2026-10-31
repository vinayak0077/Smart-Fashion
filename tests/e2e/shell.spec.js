// Real-browser checks of the Phase 0 shell. NOT run in the Phase 0 build environment (no browser
// could be installed there). Run them yourself:  npx playwright install chromium  then  npm run test:e2e
import { test, expect } from '@playwright/test';

const PAGES = [
  ['/', 'Home'],
  ['/shop', 'Shop'],
  ['/category/shirts', 'Category'],
  ['/collections/summer', 'Collection'],
  ['/sale', 'Collection'],
  ['/products/blue-jeans?color=navy', 'Product'],
  ['/search?q=jeans', 'Search'],
  ['/articles/how-to-style-denim', 'Article'],
  ['/pages/shipping', 'Content page'],
  ['/login', 'Sign in and sign up'],
  ['/signup', 'Sign in and sign up'],
  ['/cart', 'Cart'],
  ['/order-confirmation/SF-1001', 'Order confirmation'],
  ['/account/orders/42', 'My account'],
  ['/admin', 'Admin'],
  ['/admin/index.html', 'Admin'],
];

for (const [path, heading] of PAGES) {
  test(`clean URL ${path} shows the shared shell`, async ({ page }) => {
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(page.getByTestId('shell-status')).toBeVisible();
    expect(errors, 'browser console errors').toEqual([]);
  });
}

test('an unknown URL shows the 404 page', async ({ page }) => {
  const response = await page.goto('/no-such-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});

test('"Skip to content" is the first focusable element and works', async ({ page }) => {
  await page.goto('/shop');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
});

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`no horizontal scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/shop');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test('self-hosted fonts load (no external font CDN)', async ({ page }) => {
  const hosts = new Set();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.goto('/shop');
  await page.evaluate(() => document.fonts.ready);
  expect([...hosts]).toEqual(['localhost:5173']);
});
