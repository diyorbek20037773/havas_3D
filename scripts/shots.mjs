#!/usr/bin/env node
// `npm run shots`: screenshots of the Havas scene from the QA cameras (CLAUDE.md §2 visual gate).
//
//   node scripts/shots.mjs [--views entrance,shelf1m] [--quality high] [--low aisle,shelf1m] [--webgl]
//                          [--base https://localhost:5173]
//
// Loads `/?debug=1&quality=<tier>&cam=<id>` for the 5 views of qa/cameras.json plus `shelf1m` (1 m from
// a full gondola bay) and `produce1m` (1 m from the produce crates) on the high tier, and `aisle` + `shelf1m` again on the low tier (so the low tier
// is checked for "cartoon" too), waits until the store and products are loaded, and writes
// qa/shots/<id>.png (high) / <id>-<tier>.png at 1600x900, qa/shots/stats.json and qa/compare.html
// (three columns: Blender Cycles test render qa/renders/stage2/<id>.png | Havas web | Korzinka reference
// from qa/reference/<id>.* or korzinka_*<id>*.*).
// Starts the web dev server itself when nothing answers on --base.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { ensureDevServer } from './lib/devserver.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'qa', 'shots');
const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? (args[i + 1] ?? true) : d;
};
const BASE = opt('base', 'https://localhost:5173');
const cams = JSON.parse(readFileSync(join(ROOT, 'qa', 'cameras.json'), 'utf8'));
const ALL = [...cams.views.map((v) => v.id), 'shelf1m', 'produce1m'];
const views = opt('views', null)?.split(',') ?? ALL;
const QUALITY = opt('quality', 'high');
const LOW = opt('low', opt('views', null) ? '' : 'aisle,shelf1m').split(',').filter(Boolean);
const forceWebGL = args.includes('--webgl');
const jobs = [...views.map((id) => ({ id, q: QUALITY })), ...LOW.map((id) => ({ id, q: 'low' }))];
const shotName = (id, q) => (q === 'high' ? `${id}.png` : `${id}-${q}.png`);

async function main() {
  mkdirSync(OUT, { recursive: true });
  const stopServer = await ensureDevServer(ROOT, BASE, 'shots');
  const channel = (process.env.PW_CHANNEL ?? 'chrome') || undefined;
  const browser = await chromium.launch({
    channel,
    // the discrete GPU on hybrid laptops (Chrome may otherwise pick the iGPU, ~3x slower compiles/fps)
    args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
  });
  const stats = {};
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
    await ctx.addInitScript(() => localStorage.setItem('havas.lang', 'uz'));
    for (const { id, q } of jobs) {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.goto(`${BASE}/?debug=1&quality=${q}&cam=${id}${forceWebGL ? '&forceWebGL=1' : ''}`);
      await page.waitForFunction(() => document.documentElement.dataset.storeReady === '1', null, { timeout: 120_000 });
      // desktop (not the low tier) swaps the full-resolution label atlas in right after ready; shoot with it
      if (q !== 'low')
        await page
          .waitForFunction(() => (window.__havasMarks ?? []).some((m) => m[0] === 'atlas-upgraded'), null, { timeout: 20_000 })
          .catch(() => console.warn('  (label atlas upgrade not seen; shooting with the first-load atlas)'));
      // dismiss the entry screen (rendered by the UI after boot) and wait for it to leave
      const enter = page.getByTestId('enter');
      if (await enter.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) await enter.click();
      await page.getByTestId('entry-screen').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      // textures, label atlas upload and a few stable frames
      await page.waitForTimeout(3500);
      // the HUD buttons are not part of the comparison picture; the debug overlay stays
      await page.addStyleTag({ content: '.hud, .minimap, [data-testid="joystick"], [data-testid="scene-note"] { visibility: hidden !important; }' });
      await page.waitForTimeout(700);
      const file = join(OUT, shotName(id, q));
      await page.screenshot({ path: file });
      const panel = await page.evaluate(() => document.body.innerText.split('\n').filter((l) => /:|budget|scene/.test(l)).slice(0, 12));
      stats[shotName(id, q)] = { panel, errors };
      console.log(`[shots] ${id} (${q}): ${panel.filter((l) => /draw|Draw|tri|Tri|Backend|budget/.test(l)).join(' | ')}${errors.length ? `  ERRORS: ${errors.length}` : ''}`);
      await page.close();
    }
  } finally {
    await browser.close();
    stopServer();
  }
  writeFileSync(join(OUT, 'stats.json'), JSON.stringify(stats, null, 2) + '\n');
  const refFiles = existsSync(join(ROOT, 'qa', 'reference')) ? readdirSync(join(ROOT, 'qa', 'reference')) : [];
  const ref = (id) =>
    ['png', 'jpg', 'jpeg', 'webp'].map((e) => `reference/${id}.${e}`).find((p) => existsSync(join(ROOT, 'qa', p))) ??
    refFiles.filter((f) => /\.(png|jpe?g|webp)$/i.test(f) && f.startsWith('korzinka_') && f.includes(id) && !f.includes('overlay')).map((f) => `reference/${f}`)[0];
  const rows = ALL.map((id) => {
    const r = ref(id);
    const korz = r ? `<img src="${r}" alt="Korzinka ${id}">` : `<div class="missing">qa/reference/${id}.png yo'q</div>`;
    const blend = existsSync(join(ROOT, 'qa', 'renders', 'stage2', `${id}.png`))
      ? `<img src="renders/stage2/${id}.png" alt="Blender ${id}">`
      : `<div class="missing">Blender render yo'q</div>`;
    return `<section><h2>${id}</h2><div class="trio">${blend}<img src="shots/${id}.png" alt="Havas ${id}">${korz}</div></section>`;
  }).join('\n') + ALL.filter((id) => existsSync(join(OUT, shotName(id, 'low')))).map((id) =>
    `<section><h2>${id} — low tier (left: high)</h2><div class="pair"><img src="shots/${id}.png" alt="Havas ${id} high"><img src="shots/${shotName(id, 'low')}" alt="Havas ${id} low"></div></section>`,
  ).join('\n');
  writeFileSync(
    join(ROOT, 'qa', 'compare.html'),
    `<!doctype html><meta charset="utf-8"><title>Blender | Havas | Korzinka</title>
<style>body{font:14px system-ui;background:#1b1b1b;color:#eee;margin:16px}h2{font-weight:600}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.trio{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
.pair img,.trio img{width:100%;height:auto;display:block}.cols{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;color:#aaa}
.missing{display:grid;place-items:center;background:#2a2a2a;aspect-ratio:16/9;color:#999}</style>
<h1>Havas: Blender (Cycles) | Havas web | Korzinka</h1>
<div class="cols"><div>Blender test render (qa/renders/stage2, bo'sh javonlar)</div><div>Havas brauzerda (qa/shots)</div><div>Korzinka 3D (qa/reference)</div></div>
${rows}
`,
  );
  console.log(`[shots] wrote ${jobs.length} shots to qa/shots/ and qa/compare.html`);
}

main().catch((e) => {
  console.error('[shots] FAILED', e);
  process.exit(1);
});
