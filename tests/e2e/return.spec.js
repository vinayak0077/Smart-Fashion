// @path: tests/e2e/return.spec.js
/**
 * Return path (Phase 9, item 015): sign in -> open a delivered order -> 4-step return request -> see it in /account/returns.
 * Needs (set in your terminal before `npm run test:e2e`):
 *   E2E_ALLOW_ORDERS=yes            you accept that ONE real return request is created in your development project
 *   E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD   a confirmed customer account that owns the order
 *   E2E_DELIVERED_ORDER_ID=<id>     the id in /account/orders/<id> of a DELIVERED order with no return yet
 * Step words come from return-flow.js and returns.js (seen). The sign-in form and the "start a return" button are
 * in files I have NOT seen, so those two locators are ASSUMED (label and button words).
 */
import process from 'node:process';
import { expect, test } from '@playwright/test';

const ALLOWED = process.env.E2E_ALLOW_ORDERS === 'yes';
const EMAIL = process.env.E2E_CUSTOMER_EMAIL || '';
const PASSWORD = process.env.E2E_CUSTOMER_PASSWORD || '';
const ORDER_ID = process.env.E2E_DELIVERED_ORDER_ID || '';

test.describe('return path', () => {
  test.skip(
    !ALLOWED || !EMAIL || !PASSWORD || !ORDER_ID,
    'Set E2E_ALLOW_ORDERS=yes, E2E_CUSTOMER_EMAIL, E2E_CUSTOMER_PASSWORD and E2E_DELIVERED_ORDER_ID to run this test.',
  );

  test('request a return and see it in the returns list', async ({ page }) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));

    // 1. Sign in (ASSUMED labels)
    await page.goto('/login');
    await page.getByLabel(/email/i).first().fill(EMAIL);
    await page.getByLabel(/password/i).first().fill(PASSWORD);
    await page.getByRole('button', { name: /log in|sign in/i }).first().click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });

    // 2. Count the requests that already exist
    await page.goto('/account/returns');
    await expect(page.getByRole('heading', { name: /returns/i }).first()).toBeVisible();
    const before = await page.locator('.c-account__order-card').count();

    // 3. Open the order and start the return (ASSUMED button words)
    await page.goto(`/account/orders/${encodeURIComponent(ORDER_ID)}`);
    await page.getByRole('button', { name: /return/i }).first().click();
    const flow = page.locator('.c-return-flow');
    await expect(flow).toBeVisible();

    // Step 1: choose items
    await expect(flow.getByRole('heading', { name: /step 1 of 4: choose items/i })).toBeVisible();
    await flow.getByRole('combobox').first().selectOption('1');
    await flow.getByRole('button', { name: 'Continue' }).click();

    // Step 2: reason
    await expect(flow.getByRole('heading', { name: /step 2 of 4: reason/i })).toBeVisible();
    await flow.getByLabel('Reason for return').selectOption('changed_mind');
    await flow.getByRole('button', { name: 'Continue' }).click();

    // Step 3: photos (optional, skipped)
    await expect(flow.getByRole('heading', { name: /step 3 of 4: photos/i })).toBeVisible();
    await flow.getByRole('button', { name: 'Continue' }).click();

    // Step 4: review and send
    await expect(flow.getByRole('heading', { name: /step 4 of 4: review/i })).toBeVisible();
    await expect(flow.getByText('Changed my mind')).toBeVisible();
    await flow.getByRole('button', { name: 'Send return request' }).click();

    // 4. The request is in the list with a status
    await expect(async () => {
      await page.goto('/account/returns');
      await expect(page.locator('.c-account__order-card')).toHaveCount(before + 1, { timeout: 5_000 });
    }).toPass({ timeout: 40_000 });
    const newest = page.locator('.c-account__order-card').first();
    await expect(newest).toContainText(/return request/i);
    await expect(newest.locator('.c-account__badge')).toBeVisible();

    expect(problems, problems.join('\n')).toEqual([]);
  });
});

// END OF FILE
