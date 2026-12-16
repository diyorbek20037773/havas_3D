import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

interface Recipe {
  id: string;
  items: { productId: string }[];
}

const evalScene = <T>(page: Page, fn: () => T): Promise<T> => page.evaluate(fn);

/** CLAUDE.md §20 stage 12: the management scenario as one uninterrupted run. */
test('management scenario: entry, promos, recipe, search + path, order retry', async ({
  page,
  request,
}) => {
  const recipes = (
    (await (await request.get('/data/recipes.json')).json()) as { recipes: Recipe[] }
  ).recipes;
  const osh = recipes.find((r) => r.id === 'osh')!;
  const oshIds = osh.items.map((i) => i.productId);

  // 1. Link -> Havas entry screen -> enter the store.
  await openApp(page, 'uz', '?debug=1');
  await expect(page.getByTestId('entry-screen')).toBeVisible();
  await expect(page.getByRole('img', { name: 'HAVAS' })).toBeVisible();
  await expect(page.getByTestId('demo-badge')).toHaveText('Demo narxlar');
  await page.getByTestId('enter').click();
  await expect(page.getByTestId('entry-screen')).toHaveCount(0);

  // 2. Promo banner at the entrance (3D, detail glb loads in the background) and promo price tags.
  await expect
    .poll(
      () =>
        evalScene(page, () => {
          const w = window as unknown as {
            __havas?: { scene: { traverse(f: (o: { name: string }) => void): void } };
          };
          let n = 0;
          w.__havas?.scene.traverse((o) => {
            if (/banner/i.test(o.name)) n++;
          });
          return n;
        }),
      { timeout: 60_000, message: 'entrance banner mesh in the scene' },
    )
    .toBeGreaterThan(0);
  await expect
    .poll(() =>
      evalScene(page, () => {
        const w = window as unknown as { __havasProducts?: { counts: { tags: number } } };
        return w.__havasProducts?.counts.tags ?? 0;
      }),
    )
    .toBeGreaterThan(0);

  // 3. Recipes -> Osh: products highlighted -> "Hammasini savatga" -> cart count matches.
  await page.getByRole('button', { name: /^Retseptlar/ }).click();
  const card = page.getByTestId('recipe-osh');
  await card.getByRole('button', { name: "Do'konda ko'rsatish" }).click();
  await expect
    .poll(() =>
      evalScene(page, () =>
        [
          ...(
            window as unknown as { __havasUi: { highlighted(): string[] } }
          ).__havasUi.highlighted(),
        ].sort(),
      ),
    )
    .toEqual([...oshIds].sort());
  await card.getByRole('button', { name: 'Hammasini savatga' }).click();
  await expect(card.getByText("Savatga qo'shildi")).toBeVisible();
  await page.getByRole('button', { name: 'Yopish' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText(String(new Set(oshIds).size));

  // 4. Search "sut": promo accent price in the card, add, path line, then inspect another product.
  await page.getByRole('button', { name: /^Qidiruv/ }).click();
  await page.getByLabel('Mahsulot nomi').fill('sut');
  await page.getByRole('button', { name: /Sut 3,2% 1 l/ }).click();
  const product = page.getByTestId('product-card');
  await expect(product.getByTestId('promo-price')).toBeVisible();
  await product.getByRole('button', { name: /^Savatga/ }).click();
  await expect(page.getByTestId('cart-count')).toHaveText(
    String(new Set([...oshIds, 'milk-32-1l']).size),
  );
  await product.getByTestId('navigate-btn').click();
  await expect(page.getByTestId('product-card')).toHaveCount(0);
  await expect
    .poll(() =>
      evalScene(
        page,
        () =>
          (window as unknown as { __havasDebug: { pathLength: number } }).__havasDebug.pathLength,
      ),
    )
    .toBeGreaterThan(1);
  await page.getByRole('button', { name: /^Qidiruv/ }).click();
  await page.getByLabel('Mahsulot nomi').fill('guruch');
  await page
    .getByRole('button', { name: /Guruch/ })
    .first()
    .click();
  await expect(page.getByTestId('product-card')).toBeVisible();
  await page.getByRole('button', { name: 'Yopish' }).click(); // back to search
  await page.getByRole('button', { name: 'Yopish' }).click(); // close

  // 5. Cart -> order form -> submit (no Telegram token): HV- order id and a working retry.
  await page.getByTestId('cart-button').click();
  await page.getByRole('button', { name: 'Buyurtma berish' }).click();
  const form = page.getByTestId('checkout-panel');
  await form.getByLabel('Ism').fill('Test Mijoz');
  await form.getByLabel('Telefon').fill('901234567');
  await form.getByLabel('Manzil').fill("Toshkent, test ko'chasi 1");
  const ids: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('/api/order')) ids.push(((await r.json()) as { orderId: string }).orderId);
  });
  const first = page.waitForResponse('**/api/order');
  await form.getByRole('button', { name: 'Buyurtma yuborish' }).click();
  expect((await first).status()).toBe(502);
  await expect(form.getByTestId('order-error')).toContainText(/Buyurtma HV-\d+ qabul qilindi/);
  const retry = form.getByRole('button', { name: 'Qayta urinish' });
  await expect(retry).toBeVisible();
  const second = page.waitForResponse('**/api/order');
  await retry.click();
  expect((await second).status()).toBe(502);
  await expect.poll(() => ids.length).toBe(2);
  expect(ids[1]).toBe(ids[0]);
});
