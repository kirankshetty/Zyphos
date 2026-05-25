import { test } from '@playwright/test';

test('homepage loads', async ({ page }) => {
  await page.goto('/');

  console.log('URL:', page.url());
  console.log('TITLE:', await page.title());

  await page.screenshot({ path: 'debug.png' });
});