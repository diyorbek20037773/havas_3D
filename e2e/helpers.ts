import { expect, type Page } from '@playwright/test';

/** Opens the app (fresh state, chosen language) and waits until the 3D store is built. */
export async function openApp(page: Page, lang: 'uz' | 'ru' = 'uz', query = ''): Promise<void> {
  await page.addInitScript((l) => {
    // Reset state once per test; later navigations (reload) must keep it.
    if (!sessionStorage.getItem('e2e-init')) {
      sessionStorage.setItem('e2e-init', '1');
      localStorage.clear();
      localStorage.setItem('havas.lang', l);
    }
  }, lang);
  await page.goto('/' + query);
  await waitStoreReady(page);
}

/** Opens the app, picks the language and enters the store. */
export async function enterStore(page: Page, lang: 'uz' | 'ru' = 'uz', query = ''): Promise<void> {
  await openApp(page, lang, query);
  await page.getByTestId('enter').click();
  await expect(page.getByTestId('entry-screen')).toHaveCount(0);
}

/** The 3D store (shelves and products included) is built; the entry screen shows a loading bar until then. */
export async function waitStoreReady(page: Page): Promise<void> {
  await page.waitForFunction(() => document.documentElement.dataset.storeReady === '1', null, {
    timeout: 90_000,
  });
}
