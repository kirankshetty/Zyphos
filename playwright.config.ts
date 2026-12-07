import { defineConfig } from '@playwright/test';

// Use the same PORT as the dev server (.env), default 5000.
try { process.loadEnvFile('.env'); } catch {}

export default defineConfig({
  workers: 1,
  testDir: './tests',

  use: {
    browserName: 'chromium',
    headless: true,
    baseURL: `http://127.0.0.1:${process.env.PORT || 5000}`
  },

  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' }
    }
  ]
});