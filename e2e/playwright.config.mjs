import {defineConfig} from '@playwright/test';

// Browser tests against a running Khotwa container: E2E_BASE_URL (default http://127.0.0.1:3000), E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD.
// One worker: the tests share one database and build on each other (school, student, parent), in file order.
export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: {timeout: 20_000},
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3000',
    locale: 'ar-SA',
    timezoneId: 'Asia/Riyadh',
    trace: 'off',
  },
  projects: [
    {name: 'desktop', use: {browserName: 'chromium', viewport: {width: 1280, height: 800}}},
    {name: 'phone', use: {browserName: 'chromium', viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}},
  ],
});
