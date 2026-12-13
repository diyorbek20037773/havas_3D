import { expect, test } from '@playwright/test';

const backend = (page: import('@playwright/test').Page) =>
  page.getByText(/^Backend: /).or(page.getByText(/^Бэкенд: /));

test('forceWebGL=1 reports WebGL2', async ({ page }) => {
  await page.goto('/?debug=1&forceWebGL=1');
  await expect(backend(page)).toHaveText(/(WebGL2)$/, { timeout: 30_000 });
});

test('default backend is WebGPU or WebGL2', async ({ page }, info) => {
  await page.goto('/?debug=1');
  await expect(backend(page)).toHaveText(/(WebGPU|WebGL2)$/, { timeout: 30_000 });
  const text = (await backend(page).textContent()) ?? '';
  console.log(`[${info.project.name}] default backend: ${text.trim()}`);
});

test('entry screen shows logo, language switch and demo badge', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('img', { name: 'HAVAS' })).toBeVisible();
  await expect(page.getByTestId('demo-badge')).toHaveText('Demo narxlar');
  await page.getByRole('button', { name: 'Русский' }).click();
  await expect(page.getByTestId('demo-badge')).toHaveText('Демо-цены');
});
