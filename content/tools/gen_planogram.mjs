#!/usr/bin/env node
// Generates the DEMO planogram: apps/web/public/data/planogram.json from catalog.json + shelves.json.
//
//   node content/tools/gen_planogram.mjs        (also: node content/run.mjs planogram)
//
// Every shelf level of every department gets blocks of that department's products, so the store
// looks full (CLAUDE.md §2 rule 8). Heavy/large packs go low, small packs high, promo items on the
// front endcaps. The layout semantics (slot order, even spreading, rows, stacks) are defined in
// apps/web/src/world/shelves.ts; the unit test there validates this output.
// TODO(havas): replace with the real planogram of the pilot branch (same item shape).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const DATA = join(ROOT, 'apps', 'web', 'public', 'data');
const catalog = JSON.parse(readFileSync(join(DATA, 'catalog.json'), 'utf8')).products;
const { shelves } = JSON.parse(readFileSync(join(DATA, 'shelves.json'), 'utf8'));
const promos = JSON.parse(readFileSync(join(DATA, 'promos.json'), 'utf8')).promos.map((p) => p.productId);

const UNIT_GAP = 0.004; // keep in sync with shelves.ts
const ROW_GAP = 0.003;
const DEPT = { bakery: 'bread', 'tea-coffee': 'tea_coffee' };
const dept = (p) => DEPT[p.category] ?? p.category;
const STACKABLE = { box: 6, can: 2, tub: 2, egg_tray: 3, tray: 2, brick: 1, bag_flour: 1, sachet: 1 };
const LOOSE = new Set(['fruit', 'bunch']);

// deterministic PRNG (mulberry32)
let seed = 20261213;
const rnd = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const vol = (p) => p.size[0] * p.size[1] * p.size[2];
const byDept = new Map();
for (const p of catalog) {
  const d = dept(p);
  if (!byDept.has(d)) byDept.set(d, []);
  byDept.get(d).push(p);
}

function shelfOrder(a, b) {
  const ma = /^([A-Z]+)(\d+)$/.exec(a.id);
  const mb = /^([A-Z]+)(\d+)$/.exec(b.id);
  return ma[1] === mb[1] ? +ma[2] - +mb[2] : ma[1] < mb[1] ? -1 : 1;
}

function fits(p, lv) {
  return p.size[1] <= lv.clearance - 0.005 && p.size[2] <= lv.depth;
}

function rows(p, lv) {
  return Math.max(1, Math.min(8, Math.floor((lv.depth + ROW_GAP) / (p.size[2] + ROW_GAP))));
}

function stackOf(p, lv) {
  const max = STACKABLE[p.pack] ?? 1;
  if (max <= 1 || p.lay === undefined && p.pack === 'box' && p.size[1] > 0.12) return 1;
  return Math.max(1, Math.min(max, Math.floor((lv.clearance - 0.03) / p.size[1])));
}

/** Fills one level with blocks from `cands` (rotating from `start`). */
function fillLevel(shelf, lv, cands, start, opts = {}) {
  const out = [];
  const W = shelf.width - 0.02;
  let used = 0;
  let k = start;
  const target = opts.blockWidth ?? 0.33;
  let guard = 0;
  while (guard++ < 40) {
    const left = W - used - (out.length ? out.length * 0.012 : 0);
    if (left < 0.06) break;
    let pick = null;
    for (let j = 0; j < cands.length; j++) {
      const p = cands[(k + j) % cands.length];
      if (!fits(p, lv) || p.size[0] > left) continue;
      if (out.some((o) => o.productId === p.id)) continue;
      pick = p;
      k = (k + j + 1) % cands.length;
      break;
    }
    if (!pick) break;
    const unit = pick.size[0] + UNIT_GAP;
    const want = Math.max(1, Math.round((target * (0.75 + rnd() * 0.5)) / unit));
    let facings = Math.min(want, Math.floor((left + UNIT_GAP) / unit));
    // last block soaks up the remainder so the level looks full
    const rest = left - facings * unit;
    if (rest < pick.size[0] * 1.5 + 0.05) facings = Math.floor((left + UNIT_GAP) / unit);
    if (facings < 1) break;
    out.push({ productId: pick.id, shelf: shelf.id, level: lv.level, slot: out.length + 1, facings, depth: rows(pick, lv) });
    const st = stackOf(pick, lv);
    if (st > 1) out[out.length - 1].stack = st;
    used += facings * pick.size[0] + (facings - 1) * UNIT_GAP;
  }
  return out;
}

const items = [];
const depts = new Map();
for (const s of shelves) {
  if (!depts.has(s.department)) depts.set(s.department, []);
  depts.get(s.department).push(s);
}

for (const [d, list] of depts) {
  const prods = (byDept.get(d) ?? []).slice();
  if (!prods.length) {
    console.warn(`no products for department ${d}`);
    continue;
  }
  const packed = prods.filter((p) => !LOOSE.has(p.pack));
  const loose = prods.filter((p) => LOOSE.has(p.pack));
  const big = packed.filter((p) => vol(p) > 0.0025 || p.size[1] > 0.27).sort((a, b) => vol(b) - vol(a));
  const small = packed.filter((p) => !big.includes(p));
  list.sort(shelfOrder);
  let bay = 0;
  for (const shelf of list) {
    bay++;
    if (shelf.kind === 'pallet' || shelf.kind === 'promo_bin') {
      // floor promo stacks: one product, every layer filled edge to edge (rows to the back)
      const p = catalog.find((q) => q.id === shelf.product);
      if (!p) {
        console.warn(`${shelf.id}: unknown product ${shelf.product}`);
        continue;
      }
      for (const lv of shelf.levels) {
        const facings = Math.max(1, Math.floor((shelf.width + UNIT_GAP) / (p.size[0] + UNIT_GAP)));
        const depth = Math.max(1, Math.floor((lv.depth + ROW_GAP) / (p.size[2] + ROW_GAP)));
        const it = { productId: p.id, shelf: shelf.id, level: lv.level, slot: 1, facings, depth };
        const st = STACKABLE[p.pack] ? Math.max(1, Math.min(STACKABLE[p.pack], Math.floor((lv.clearance - 0.01) / p.size[1]))) : 1;
        if (st > 1) it.stack = st;
        items.push(it);
      }
      continue;
    }
    if (shelf.kind === 'produce_table') {
      const n = shelf.slots ?? 6;
      for (const lv of shelf.levels)
        for (let c = 1; c <= n; c++) {
          const p = loose[(bay * 7 + lv.level * 3 + c) % loose.length];
          items.push({ productId: p.id, shelf: shelf.id, level: lv.level, slot: c, facings: 1, depth: 1 });
        }
      continue;
    }
    const isEndcap = shelf.kind === 'endcap';
    const promo = packed.filter((p) => promos.includes(p.id));
    for (const lv of shelf.levels) {
      let cands;
      if (d === 'produce') cands = loose.filter((p) => p.pack === 'bunch' || p.shape === 'cabbage' || p.shape === 'pepper' || p.shape === 'cucumber' || p.shape === 'eggplant' || p.shape === 'lemon');
      else if (isEndcap && promo.length && shelf.id.startsWith('XF')) cands = [...promo, ...big, ...small.filter((p) => !promo.includes(p))];
      else if (lv.level === 1 && big.length) cands = [...big, ...small];
      else if (lv.level >= 4) cands = [...small, ...big];
      else cands = [...small, ...big];
      const start = Math.floor(bay * 2.3 + lv.level * 1.7) % Math.max(1, cands.length);
      const lvl = fillLevel(shelf, lv, cands, start, { blockWidth: isEndcap ? 0.5 : d === 'produce' ? 0.45 : 0.3 });
      items.push(...lvl);
    }
  }
}

const out = {
  _todo: 'TODO(havas): demo planogram generated by content/tools/gen_planogram.mjs; replace with the pilot branch planogram',
  version: 1,
  doc: 'slot = block order left-to-right as the customer faces the shelf (produce tables: crate number); facings = units side by side; depth = rows; stack = units on top of each other. Semantics: apps/web/src/world/shelves.ts',
  items,
};
writeFileSync(join(DATA, 'planogram.json'), JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{') + '\n');
const placed = new Set(items.map((i) => i.productId));
const missing = catalog.filter((p) => !placed.has(p.id)).map((p) => p.id);
console.log(`[planogram] ${items.length} blocks on ${new Set(items.map((i) => i.shelf)).size} shelves; ${placed.size}/${catalog.length} products placed`);
if (missing.length) console.log(`[planogram] not placed: ${missing.join(', ')}`);
