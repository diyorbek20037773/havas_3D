import { mkdirSync } from 'node:fs';
import { test } from '@playwright/test';
import { openApp } from './helpers';

const DIR = 'test-results/ui';

/** Visual QA screenshots of the HUD (not assertions): entry, HUD, settings, cart. */
test('ui screenshots', async ({ page }, info) => {
  mkdirSync(DIR, { recursive: true });
  const name = info.project.name;
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-init')) {
      sessionStorage.setItem('e2e-init', '1');
      localStorage.clear();
      localStorage.setItem('havas.lang', 'uz');
    }
  });
  await page.goto('/');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DIR}/${name}-1-entry-loading.png` });
  await openApp(page, 'uz');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${DIR}/${name}-2-entry-ready.png` });
  await page.getByTestId('enter').click();
  await page.getByTestId('entry-screen').waitFor({ state: 'detached' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${DIR}/${name}-3-hud.png` });
  await page.getByTestId('settings-button').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DIR}/${name}-4-settings.png` });
  await page.getByRole('button', { name: 'Yopish' }).click();
  await page.getByRole('button', { name: /^Retseptlar/ }).click();
  await page.getByTestId('recipe-osh').getByRole('button', { name: 'Hammasini savatga' }).click();
  await page.getByRole('button', { name: 'Yopish' }).click();
  await page.getByTestId('cart-button').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DIR}/${name}-5-cart.png` });
});
