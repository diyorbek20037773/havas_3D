import { expect, test } from '@playwright/test';
import { enterStore, waitStoreReady } from './helpers';

test('search "sut" finds the milk product and opens its card', async ({ page }) => {
  await enterStore(page);
  await page.getByRole('button', { name: /^Qidiruv/ }).click();
  await page.getByLabel('Mahsulot nomi').fill('sut');
  const hit = page.getByRole('button', { name: /Sut 3,2% 1 l/ });
  await expect(hit).toBeVisible();
  await hit.click();
  const card = page.getByTestId('product-card');
  await expect(card.getByText("14 990 so'm")).toBeVisible();
  await card.getByRole('button', { name: "Ko'paytirish" }).click();
  await card.getByRole('button', { name: /^Savatga/ }).click();
  await expect(card.getByText('Savatda: 2')).toBeVisible();
  await expect(page.getByTestId('cart-count')).toHaveText('1');
});

test('search tolerates typos', async ({ page }) => {
  await enterStore(page);
  await page.getByRole('button', { name: /^Qidiruv/ }).click();
  await page.getByLabel('Mahsulot nomi').fill('kefr');
  await expect(page.getByRole('button', { name: /Kefir 1 l/ })).toBeVisible();
});

test('Osh recipe: "Hammasini savatga" fills the cart and survives reload', async ({ page }) => {
  await enterStore(page);
  await page.getByRole('button', { name: /^Retseptlar/ }).click();
  const osh = page.getByTestId('recipe-osh');
  await osh.getByRole('button', { name: 'Hammasini savatga' }).click();
  await expect(osh.getByText("Savatga qo'shildi")).toBeVisible();
  await page.getByRole('button', { name: 'Yopish' }).click();
  await expect(page.getByTestId('cart-count')).toHaveText('7');
  await page.reload();
  await waitStoreReady(page);
  await page.getByTestId('enter').click();
  await expect(page.getByTestId('cart-count')).toHaveText('7');
});

async function fillCartWithMilk(page: import('@playwright/test').Page): Promise<void> {
  await page.getByRole('button', { name: /^Qidiruv/ }).click();
  await page.getByLabel('Mahsulot nomi').fill('sut');
  await page.getByRole('button', { name: /Sut 3,2% 1 l/ }).click();
  await page
    .getByTestId('product-card')
    .getByRole('button', { name: /^Savatga/ })
    .click();
  await page.getByRole('button', { name: 'Yopish' }).click(); // back to search
  await page.getByRole('button', { name: 'Yopish' }).click(); // close
  await page.getByTestId('cart-button').click();
  await page.getByRole('button', { name: 'Buyurtma berish' }).click();
}

test('order form rejects a bad phone on the client', async ({ page }) => {
  await enterStore(page);
  await fillCartWithMilk(page);
  let posted = false;
  await page.route('**/api/order', (route) => {
    posted = true;
    return route.abort();
  });
  const form = page.getByTestId('checkout-panel');
  await form.getByLabel('Ism').fill('Test');
  await form.getByLabel('Telefon').fill('12345');
  await form.getByLabel('Manzil').fill("Toshkent, test ko'chasi 1");
  await form.getByLabel('Telefon').blur();
  await expect(form.getByText(/Telefon \+998 va 9 ta raqam/)).toBeVisible();
  await form.getByRole('button', { name: 'Buyurtma yuborish' }).click();
  await expect(form.getByText(/Telefon \+998 va 9 ta raqam/)).toBeVisible();
  expect(posted).toBe(false);
});

test('full order against the API without Telegram token shows the retry state', async ({
  page,
  request,
}) => {
  await expect
    .poll(async () => (await request.get('/api/health').catch(() => null))?.ok() ?? false, {
      timeout: 30_000,
    })
    .toBe(true);
  await enterStore(page);
  await fillCartWithMilk(page);
  const form = page.getByTestId('checkout-panel');
  await form.getByLabel('Ism').fill('Test Mijoz');
  await form.getByLabel('Telefon').fill('901234567');
  await expect(form.getByLabel('Telefon')).toHaveValue('+998 90 123 45 67');
  await form.getByLabel('Manzil').fill("Toshkent, test ko'chasi 1");
  const orderIds: string[] = [];
  const keys: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/order')) {
      keys.push((r.postDataJSON() as { idempotencyKey: string }).idempotencyKey);
    }
  });
  page.on('response', async (r) => {
    if (r.url().endsWith('/api/order')) {
      orderIds.push(((await r.json()) as { orderId: string }).orderId);
    }
  });
  const submit = form.getByRole('button', { name: 'Buyurtma yuborish' });
  const first = page.waitForResponse('**/api/order');
  await submit.click();
  expect((await first).status()).toBe(502);
  await expect(form.getByTestId('order-error')).toContainText(/Buyurtma HV-\d+ qabul qilindi/);
  const retry = form.getByRole('button', { name: 'Qayta urinish' });
  await expect(retry).toBeVisible();
  const second = page.waitForResponse('**/api/order');
  await retry.click();
  expect((await second).status()).toBe(502);
  await expect(form.getByTestId('order-error')).toContainText(/Buyurtma HV-\d+ qabul qilindi/);
  await expect.poll(() => orderIds.length).toBe(2);
  expect(orderIds[1]).toBe(orderIds[0]);
  expect(keys[1]).toBe(keys[0]);
});
