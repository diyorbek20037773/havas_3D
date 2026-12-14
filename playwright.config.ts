import { defineConfig, devices } from '@playwright/test';

// WebGPU attempt in headless Chromium; falls back to WebGL2 when unavailable.
// PW_CHANNEL (default "chrome") uses the installed Google Chrome; set PW_CHANNEL= to use
// Playwright's bundled Chromium (`npx playwright install chromium`).
const channel = (process.env.PW_CHANNEL ?? 'chrome') || undefined;
const launchOptions = {
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
};

export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'https://localhost:5173',
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    url: 'https://localhost:5173',
    ignoreHTTPSErrors: true,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // Never talk to the real Telegram, and keep fallback files out of apps/api/data.
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_CHAT_ID: '',
      ORDERS_FALLBACK_PATH: 'test-results/e2e-orders-fallback.jsonl',
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, launchOptions } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel, launchOptions } },
  ],
});
