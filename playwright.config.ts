import { defineConfig, devices } from '@playwright/test';

// WebGPU attempt in headless Chromium; falls back to WebGL2 when unavailable.
// PW_CHANNEL (default "chrome") uses the installed Google Chrome; set PW_CHANNEL= to use
// Playwright's bundled Chromium (`npx playwright install chromium`).
const channel = (process.env.PW_CHANNEL ?? 'chrome') || undefined;
// E2E_PORT lets e2e run when another dev server already holds 5173.
const port = process.env.E2E_PORT ?? '5173';
const baseURL = `https://localhost:${port}`;
const launchOptions = {
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--ignore-gpu-blocklist',
    // Hybrid laptops: use the discrete GPU, not the iGPU.
    '--force_high_performance_gpu',
  ],
};

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      port === '5173'
        ? 'npm run dev'
        : `npx concurrently -k -n web,api "npm run dev -w apps/web -- --port ${port}" "npm run dev:api"`,
    url: baseURL,
    ignoreHTTPSErrors: true,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // Never talk to the real Telegram, and keep fallback files out of apps/api/data.
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_CHAT_ID: '',
      ORDERS_FALLBACK_PATH: 'test-results/e2e-orders-fallback.jsonl',
      // Many order specs run within a minute; production keeps the default 5/min.
      RATE_LIMIT_MAX: '100',
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel, launchOptions } },
  ],
});
