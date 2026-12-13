#!/usr/bin/env node
// `npm run shots`: screenshots of the Havas scene from the QA cameras (CLAUDE.md §2 visual gate).
//
//   node scripts/shots.mjs [--views entrance,shelf1m] [--webgl] [--base https://localhost:5173]
//
// Loads `/?debug=1&cam=<id>` for the 5 views of qa/cameras.json plus `shelf1m` (1 m from a full
// gondola bay), waits until the store and products are loaded, and writes qa/shots/<id>.png at
// 1600x900, qa/shots/stats.json (draw calls, triangles, backend) and qa/compare.html
// (Korzinka reference from qa/reference/<id>.(png|jpg) on the left, Havas on the right).
// Starts the web dev server itself when nothing answers on --base.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'qa', 'shots');
const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? (args[i + 1] ?? true) : d;
};
const BASE = opt('base', 'https://localhost:5173');
const cams = JSON.parse(readFileSync(join(ROOT, 'qa', 'cameras.json'), 'utf8'));
const ALL = [...cams.views.map((v) => v.id), 'shelf1m'];
const views = opt('views', null)?.split(',') ?? ALL;
const forceWebGL = args.includes('--webgl');

async function up() {
  try {
    const r = await fetch(BASE, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // local self-signed dev certificate only
  if (await up()) return null;
  console.log('[shots] starting web dev server...');
  const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'dev', '-w', 'apps/web'], {
    cwd: ROOT,
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
  for (let i = 0; i < 120; i++) {
    if (await up()) return child;
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error(`dev server did not answer on ${BASE}`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const server = await ensureServer();
  const channel = (process.env.PW_CHANNEL ?? 'chrome') || undefined;
  const browser = await chromium.launch({
    channel,
    args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--ignore-gpu-blocklist'],
  });
  const stats = {};
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
    await ctx.addInitScript(() => localStorage.setItem('havas.lang', 'uz'));
    for (const id of views) {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.goto(`${BASE}/?debug=1&cam=${id}${forceWebGL ? '&forceWebGL=1' : ''}`);
      await page.waitForFunction(() => document.documentElement.dataset.storeReady === '1', null, { timeout: 120_000 });
      // dismiss the entry screen (rendered by the UI after boot) and wait for it to leave
      const enter = page.getByTestId('enter');
      if (await enter.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) await enter.click();
      await page.getByTestId('entry-screen').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      // textures, label atlas upload and a few stable frames
      await page.waitForTimeout(3500);
      // the HUD buttons are not part of the comparison picture; the debug overlay stays
      await page.addStyleTag({ content: '.hud, .minimap, [data-testid="joystick"] { visibility: hidden !important; }' });
      await page.waitForTimeout(700);
      const file = join(OUT, `${id}.png`);
      await page.screenshot({ path: file });
      const panel = await page.evaluate(() => document.body.innerText.split('\n').filter((l) => /:|budget|scene/.test(l)).slice(0, 12));
      stats[id] = { panel, errors };
      console.log(`[shots] ${id}: ${panel.filter((l) => /draw|Draw|tri|Tri|Backend|budget/.test(l)).join(' | ')}${errors.length ? `  ERRORS: ${errors.length}` : ''}`);
      await page.close();
    }
  } finally {
    await browser.close();
    server?.kill();
  }
  writeFileSync(join(OUT, 'stats.json'), JSON.stringify(stats, null, 2) + '\n');
  const ref = (id) => ['png', 'jpg', 'jpeg', 'webp'].map((e) => `reference/${id}.${e}`).find((p) => existsSync(join(ROOT, 'qa', p)));
  const rows = ALL.map((id) => {
    const r = ref(id);
    const left = r ? `<img src="${r}" alt="Korzinka ${id}">` : `<div class="missing">qa/reference/${id}.png yo'q</div>`;
    return `<section><h2>${id}</h2><div class="pair">${left}<img src="shots/${id}.png" alt="Havas ${id}"></div></section>`;
  }).join('\n');
  writeFileSync(
    join(ROOT, 'qa', 'compare.html'),
    `<!doctype html><meta charset="utf-8"><title>Korzinka vs Havas</title>
<style>body{font:14px system-ui;background:#1b1b1b;color:#eee;margin:16px}h2{font-weight:600}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}.pair img{width:100%;height:auto;display:block}
.missing{display:grid;place-items:center;background:#2a2a2a;aspect-ratio:16/9;color:#999}</style>
<h1>Chapda Korzinka (qa/reference), o'ngda Havas (qa/shots)</h1>
${rows}
`,
  );
  console.log(`[shots] wrote ${views.length} shots to qa/shots/ and qa/compare.html`);
}

main().catch((e) => {
  console.error('[shots] FAILED', e);
  process.exit(1);
});
