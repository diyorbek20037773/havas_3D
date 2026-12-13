import { expect, type Page } from '@playwright/test';

/** Opens the app, picks the language and enters the store. */
export async function enterStore(page: Page, lang: 'uz' | 'ru' = 'uz'): Promise<void> {
  await page.addInitScript((l) => {
    // Reset state once per test; later navigations (reload) must keep it.
    if (!sessionStorage.getItem('e2e-init')) {
      sessionStorage.setItem('e2e-init', '1');
      localStorage.clear();
      localStorage.setItem('havas.lang', l);
    }
  }, lang);
  await page.goto('/');
  await page.getByTestId('enter').click();
  await expect(page.getByTestId('entry-screen')).toHaveCount(0);
}
