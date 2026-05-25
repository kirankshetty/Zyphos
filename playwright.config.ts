import { defineConfig } from '@playwright/test';

export default defineConfig({
  workers: 1,
  testDir: './tests',

  use: {
    browserName: 'chromium',
    headless: true,
    baseURL: 'http://127.0.0.1:5000'
  },

  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' }
    }
  ]
});