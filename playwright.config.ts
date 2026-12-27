import { defineConfig, devices } from '@playwright/test';
// Uses the Chrome already installed. Set E2E_WEBKIT=1 after `npx playwright install webkit` to add Safari's engine.
const { defaultBrowserType: _, ...iphone } = devices['iPhone 15'];
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  // GitHub's machines are smaller. There a failed test gets one more try, and is then listed as "flaky".
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  timeout: 40_000,
  expect: { timeout: 6000 },
  reporter: 'line',
  use: { baseURL: 'http://localhost:5198', locale: 'en-GB', actionTimeout: 8000, screenshot: 'only-on-failure' },
webServer: [
    { command: 'npm run build && npm run preview', url: 'http://localhost:5198', reuseExistingServer: true },
    // ExFin with its server, on a new empty database, and a stand-in for Google.
    { command: 'node e2e/local.mjs --fresh', url: 'http://localhost:5197/api/me', reuseExistingServer: true, timeout: 120_000 },
  ],
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 860 }, channel: 'chrome' } },
    { name: 'android', use: { ...devices['Pixel 7'], channel: 'chrome' } },
    { name: 'iphone-size', use: { ...iphone, channel: 'chrome' } },
    // Real Chrome on a connected Android phone or emulator. Run with --workers=1: there is only one Chrome.
    // Answers may come later there: an emulator stands still for seconds when the computer is busy.
    ...(process.env.E2E_ANDROID
      ? [{ name: 'android-device', expect: { timeout: 15_000 }, use: { channel: 'chrome', actionTimeout: 15_000 } }]
      : []),
    ...(process.env.E2E_WEBKIT ? [{ name: 'iphone-webkit', use: { ...devices['iPhone 15'] } }] : []),
  ],
});
