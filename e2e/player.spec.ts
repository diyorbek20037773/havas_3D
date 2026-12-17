import { expect, test, type Page } from '@playwright/test';
import { waitStoreReady } from './helpers';

async function enter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e-init')) {
      sessionStorage.setItem('e2e-init', '1');
      localStorage.clear();
      localStorage.setItem('havas.lang', 'uz');
    }
  });
  await page.goto('/?debug=1');
  await waitStoreReady(page);
  await page.getByTestId('enter').click();
  await expect(page.getByTestId('entry-screen')).toHaveCount(0);
  await page.waitForFunction(() => {
    const d = (window as unknown as { __havasDebug?: { frames: number } }).__havasDebug;
    return !!d && d.frames > 5;
  });
}

type Dbg = { pos: [number, number]; blockedFrames: number; playerCell: [number, number] };
const dbg = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as { __havasDebug: Dbg }).__havasDebug;
    return { pos: d.pos, blocked: d.blockedFrames, cell: d.playerCell };
  });

/** Records every frame's cell so a blocked cell can never slip between polls. */
async function trackBlocked(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __havasDebug: { playerCell: [number, number]; isBlockedCell(x: number, z: number): boolean };
      __bad: number;
    };
    w.__bad = 0;
    const tick = (): void => {
      const [cx, cz] = w.__havasDebug.playerCell;
      if (w.__havasDebug.isBlockedCell(cx, cz)) w.__bad++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
const bad = (page: Page) => page.evaluate(() => (window as unknown as { __bad: number }).__bad);

test('walk from the entrance to the checkout area without entering a blocked cell', async ({
  page,
}, info) => {
  await enter(page);
  await trackBlocked(page);
  const start = await dbg(page);
  expect(start.pos[1]).toBeGreaterThan(7.5); // spawn is by the entrance

  if (info.project.name === 'mobile') {
    // joystick: push up-left (forward + strafe left), then straight left along the checkout row
    const stick = page.getByTestId('joystick');
    const box = (await stick.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy - 40);
    await page.waitForTimeout(500); // forward a little: leave the wall by the entrance
    await page.mouse.move(cx - 46, cy); // strafe left (west)
    await expect.poll(async () => (await dbg(page)).pos[0], { timeout: 40_000 }).toBeLessThan(0);
    await page.mouse.up();
  } else {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyW');
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyA');
    await expect.poll(async () => (await dbg(page)).pos[0], { timeout: 40_000 }).toBeLessThan(0);
    await page.keyboard.up('KeyA');
    await page.keyboard.up('ShiftLeft');
  }
  const end = await dbg(page);
  expect(end.pos[1]).toBeGreaterThan(5); // still on the checkout side of the hall
  expect(await bad(page)).toBe(0);
  expect(end.blocked).toBe(0);
});

test('a wall stops the player (no walking through shelves)', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'keys only');
  await enter(page);
  await trackBlocked(page);
  // face the produce tables (west of x=10 at z 1..6): look west then walk north-east into them
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(3000);
  await page.keyboard.up('KeyD');
  const p = (await dbg(page)).pos;
  expect(p[0]).toBeLessThanOrEqual(13 - 0.3 + 0.01); // vestibule/hall right limit
  expect(await bad(page)).toBe(0);
});

test('minimap: department teleport', async ({ page }) => {
  await enter(page);
  const before = (await dbg(page)).pos;
  await page.getByTestId('minimap').click();
  await expect(page.getByTestId('map-panel')).toBeVisible();
  await page.getByTestId('dept-dairy').click();
  await expect(page.getByTestId('map-panel')).toHaveCount(0);
  await expect
    .poll(async () => {
      const p = (await dbg(page)).pos;
      return Math.hypot(p[0] - before[0], p[1] - before[1]);
    })
    .toBeGreaterThan(8);
  const after = await dbg(page);
  expect(after.pos[1]).toBeLessThan(-6); // dairy is along the back wall
});

test('search "sut" then "Yo\'l ko\'rsatish" creates a path', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: /^Qidiruv/ }).click();
  await page.getByLabel('Mahsulot nomi').fill('sut');
  await page.getByRole('button', { name: /Sut 3,2% 1 l/ }).click();
  await page.getByTestId('navigate-btn').click();
  await expect(page.getByTestId('product-card')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __havasDebug: { pathLength: number } }).__havasDebug.pathLength,
      ),
    )
    .toBeGreaterThan(5);
});

test('settings persist', async ({ page }) => {
  await enter(page);
  await page.getByTestId('settings-button').click();
  await page.getByLabel(/Yurganda kamera tebranishi/).setChecked(false);
  await page.reload();
  const stored = await page.evaluate(() => localStorage.getItem('havas.settings'));
  expect(JSON.parse(stored ?? '{}')).toMatchObject({ headBob: false });
});

test('pick a product on a shelf (E on desktop, tap on mobile) opens its card', async ({
  page,
}, info) => {
  await enter(page);
  const target = await page.evaluate(async () => {
    const [shelves, plan, catalog] = await Promise.all([
      fetch('/data/shelves.json').then((r) => r.json()),
      fetch('/data/planogram.json').then((r) => r.json()),
      fetch('/data/catalog.json').then((r) => r.json()),
    ]);
    const shelf = shelves.shelves.find((s: { id: string }) => s.id === 'D4');
    const level = shelf.levels.find((l: { level: number }) => l.level === 3);
    const names = plan.items
      .filter((i: { shelf: string; level: number }) => i.shelf === 'D4' && i.level === 3)
      .map(
        (i: { productId: string }) =>
          catalog.products.find((p: { id: string }) => p.id === i.productId).name.uz,
      );
    const [ox, , oz] = shelf.origin as number[];
    const [nx, , nz] = shelf.normal as number[];
    const dist = 0.9;
    const eyeY = 1.65;
    return {
      x: ox! + nx! * dist,
      z: oz! + nz! * dist,
      yaw: Math.atan2(nx!, nz!),
      pitch: Math.atan2(level.y + 0.12 - eyeY, dist),
      names,
    };
  });
  expect(target.names.length).toBeGreaterThan(0);
  await page.evaluate((t) => {
    (window as unknown as { __havasDebug: { placeAt(...a: number[]): void } }).__havasDebug.placeAt(
      t.x,
      t.z,
      t.yaw,
      t.pitch,
    );
  }, target);
  await page.waitForTimeout(300);
  if (info.project.name === 'mobile') {
    const vp = page.viewportSize()!;
    await page.mouse.click(vp.width / 2, vp.height / 2);
  } else {
    await page.keyboard.press('KeyE');
  }
  const card = page.getByTestId('product-card');
  await expect(card).toBeVisible();
  const title = (await card.getByRole('heading').first().textContent()) ?? '';
  expect(target.names).toContain(title.trim());
});
