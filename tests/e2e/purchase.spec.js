// @path: tests/e2e/purchase.spec.js
/**
 * Purchase path (Phase 9, item 014): product page -> add to cart -> cart -> checkout -> Cash on Delivery -> confirmation.
 * Needs (set in your terminal before `npm run test:e2e`):
 *   E2E_ALLOW_ORDERS=yes      you accept that ONE real test order is placed in your development project
 *   E2E_PRODUCT_SLUG=<slug>   a published product that is in stock and can be delivered to the test PIN code
 *   E2E_PIN=110001            optional, a PIN code your shipping zones deliver to (default 110001)
 * Text and field names below come from the files I have seen (product.js, cart.js, checkout.js). The address form,
 * size picker, payment choice and terms box are in components I have NOT seen, so those locators are ASSUMED
 * (found by visible label or button words). If a step fails, send me the Playwright error and I will match the locator.
 */
import process from 'node:process';
import { expect, test } from '@playwright/test';

const ALLOWED = process.env.E2E_ALLOW_ORDERS === 'yes';
const SLUG = process.env.E2E_PRODUCT_SLUG || '';
const PIN = process.env.E2E_PIN || '110001';

test.describe('purchase path', () => {
  test.skip(!ALLOWED || !SLUG, 'Set E2E_ALLOW_ORDERS=yes and E2E_PRODUCT_SLUG=<slug> to run this test.');

  test('browse, add to cart, check out with Cash on Delivery', async ({ page }) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console error: ${message.text()}`);
    });

    // 1. Product page
    await page.goto(`/products/${encodeURIComponent(SLUG)}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.getByText('Product not found')).toHaveCount(0);

    // 2. Pick the first size that can be chosen (ASSUMED: sizes are radios or buttons in a group named "Size")
    const sizeGroup = page.getByRole('group', { name: /size/i }).first();
    if (await sizeGroup.count()) {
      const choices = sizeGroup.getByRole('radio');
      const buttons = sizeGroup.getByRole('button');
      const list = (await choices.count()) ? choices : buttons;
      const total = await list.count();
      for (let i = 0; i < total; i += 1) {
        if (await list.nth(i).isEnabled()) {
          await list.nth(i).click();
          break;
        }
      }
    }

    // 3. Add to cart
    const addButton = page.getByRole('button', { name: /add to cart/i }).first();
    await expect(addButton).toBeEnabled(); // stays off until stock is loaded
    await addButton.click();

    // 4. Cart: not empty, then go to checkout
    await page.goto('/cart');
    await expect(page.getByText('Your cart is empty')).toHaveCount(0);
    await expect(page.locator('.c-cart__lines li').first()).toBeVisible();
    await page.getByRole('link', { name: /checkout/i }).first().click();
    await expect(page).toHaveURL(/\/checkout/);

    // 5. Address (ASSUMED labels; a field that is not there is skipped)
    const stamp = Date.now();
    const text = [
      [/full name|^name/i, 'E2E Test Buyer'],
      [/email/i, `e2e+${stamp}@example.com`],
      [/phone|mobile/i, '9999999999'],
      [/address line 1|street|^address/i, '12 Test Street'],
      [/city|town/i, 'New Delhi'],
      [/pin ?code|postal|zip/i, PIN],
    ];
    for (const [label, value] of text) {
      const field = page.getByLabel(label).first();
      if (await field.count()) await field.fill(value);
    }
    const state = page.getByLabel(/state/i).first();
    if (await state.count()) {
      const tag = await state.evaluate((node) => node.tagName);
      if (tag === 'SELECT') await state.selectOption({ index: 1 });
      else await state.fill('Delhi');
    }

    // 6. The delivery check answers, then Cash on Delivery and the terms box
    await expect(page.getByText(/delivery is available to this pin code/i)).toBeVisible();
    await page.getByLabel(/cash on delivery/i).first().check();
    const codConfirm = page.getByLabel(/i will pay|confirm.*cash|pay.*on delivery/i);
    if (await codConfirm.count()) await codConfirm.first().check();
    await page.getByLabel(/terms/i).first().check();

    // 7. Place the order and land on the confirmation page
    await page.getByRole('button', { name: /place order/i }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/SF-/, { timeout: 45_000 });
    await expect(page.getByText(/SF-\d+/).first()).toBeVisible();
    await expect(page.getByText('We could not find this order')).toHaveCount(0);

    // 8. The cart was emptied by the server-confirmed order
    await page.goto('/cart');
    await expect(page.getByText('Your cart is empty')).toBeVisible();

    expect(problems, problems.join('\n')).toEqual([]);
  });
});

// END OF FILE
