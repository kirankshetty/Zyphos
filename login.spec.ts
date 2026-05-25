import { test, expect } from '@playwright/test';

test('user can login', async ({ page }) => {
  await page.goto('http://127.0.0.1:5000/hfactor/');

  await page.fill('input[type="email"]', 'admin@hfactor.app');
  await page.fill('input[type="password"]', 'hfactor');

  await page.click('button[type="submit"]');

  await expect(page).toHaveURL(/dashboard/);
});