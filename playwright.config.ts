import { defineConfig, devices } from '@playwright/test';
// Uses the Chrome already installed. Set E2E_WEBKIT=1 after `npx playwright install webkit` to add Safari's engine.
const { defaultBrowserType: _, ...iphone } = devices['iPhone 15'];
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  workers: 4,
  timeout: 40_000,
  expect: { timeout: 6000 },
  reporter: 'line',
  use: { baseURL: 'http://localhost:5198', locale: 'en-GB', actionTimeout: 8000, screenshot: 'only-on-failure' },
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:5198', reuseExistingServer: true },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 860 }, channel: 'chrome' } },
    { name: 'android', use: { ...devices['Pixel 7'], channel: 'chrome' } },
    { name: 'iphone-size', use: { ...iphone, channel: 'chrome' } },
    // Real Chrome on a connected Android phone or emulator. Run with --workers=1: there is only one Chrome.
    ...(process.env.E2E_ANDROID ? [{ name: 'android-device', use: { channel: 'chrome' } }] : []),
    ...(process.env.E2E_WEBKIT ? [{ name: 'iphone-webkit', use: { ...devices['iPhone 15'] } }] : []),
  ],
});
