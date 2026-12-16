#!/usr/bin/env node
// Content step `labels` (node content/run.mjs labels): bakes the product label atlas once, so the
// app downloads an image instead of drawing ~500 tiles of type at runtime (CLAUDE.md §15 load time).
//
// Opens apps/web/src/products/labels/bake.html in headless Chrome (same generator as the runtime,
// same OFL fonts) and writes apps/web/public/assets/labels/{atlas-4096.webp, atlas-2048.webp, atlas-1024.webp, atlas.json}.
// Re-run after catalog/promo/planogram/label changes; the runtime detects a stale bake by hash
// and falls back to drawing (or force that with ?labels=runtime).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { ensureDevServer } from '../../scripts/lib/devserver.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'apps', 'web', 'public', 'assets', 'labels');
const BASE = process.env.HAVAS_BASE ?? 'https://localhost:5173';

const stop = await ensureDevServer(ROOT, BASE, 'labels');
let browser;
try {
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'chrome' });
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  page.on('pageerror', (e) => console.error('[labels] page error', String(e)));
  await page.goto(`${BASE}/src/products/labels/bake.html?q=0.9`);
  const res = await page.evaluate(async () => {
    for (let i = 0; i < 600 && !window.__bake; i++) await new Promise((r) => setTimeout(r, 100));
    return await window.__bake;
  });
  mkdirSync(OUT, { recursive: true });
  let bytes = 0;
  for (const [name, b64] of Object.entries(res.images)) {
    const buf = Buffer.from(b64, 'base64');
    bytes += buf.length;
    writeFileSync(join(OUT, name), buf);
    console.log(`[labels] ${name}: ${(buf.length / 1024).toFixed(0)} KB`);
  }
  const meta = {
    doc: 'Baked by content/tools/bake_labels.mjs. UV rects [u0, v0, us, vs], v down (texture flipY = false).',
    inputsHash: res.inputsHash,
    size: res.size,
    density: Math.round(res.density),
    images: { 4096: 'atlas-4096.webp', 2048: 'atlas-2048.webp', 1024: 'atlas-1024.webp' },
    entries: res.entries,
  };
  writeFileSync(join(OUT, 'atlas.json'), JSON.stringify(meta) + '\n');
  console.log(`[labels] ${Object.keys(res.entries).length} products, hash ${res.inputsHash}, images ${(bytes / 1048576).toFixed(2)} MB`);
} finally {
  await browser?.close();
  stop();
}
