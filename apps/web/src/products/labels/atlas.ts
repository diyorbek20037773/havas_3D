/**
 * Label atlas: one canvas holding, per product, its packaging print (label tile, laid out like the
 * archetype's UV net), a front-view impostor with alpha (far LOD) and its shelf price tag.
 * Photos (catalog `photo`) replace the procedural front panel when present (CLAUDE.md §8).
 */
import type { Archetype, LabelLayout, V3 } from '../archetypes';
import type { CatalogProduct } from '../types';
import {
  FONT_FILES,
  drawBack,
  drawCrust,
  drawFlap,
  drawFront,
  drawPriceTag,
  drawSide,
  drawTrayTop,
  rngFor,
  type Ctx,
  type Rect,
} from './draw';

/** [u0, v0, us, vs] in atlas UV (v down, texture flipY = false). */
export type UVRect = [number, number, number, number];

export interface AtlasEntry {
  label: UVRect | null;
  impostor: UVRect;
  tag: UVRect;
}

export interface AtlasResult {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  size: number;
  entries: Map<string, AtlasEntry>;
  density: number;
}

export interface AtlasInput {
  product: CatalogProduct;
  arch: Archetype | null;
  /** Size the archetype mesh is built at (its UV net); the label is drawn into that net. */
  ref: V3 | null;
  /** Price shown on the tag and the old price when on promo. */
  price: number;
  oldPrice: number | null;
}

const PAD = 3;
let fontsReady: Promise<void> | null = null;

export function loadLabelFonts(): Promise<void> {
  fontsReady ??= (async () => {
    const set = (
      typeof document !== 'undefined'
        ? document.fonts
        : (self as unknown as { fonts: FontFaceSet }).fonts
    ) as FontFaceSet;
    await Promise.all(
      Object.entries(FONT_FILES).map(async ([fam, url]) => {
        try {
          set.add(await new FontFace(fam, `url(${url})`).load());
        } catch (e) {
          console.warn('label font failed', fam, e);
        }
      }),
    );
  })();
  return fontsReady;
}

interface Tile {
  id: string;
  kind: 'label' | 'impostor' | 'tag';
  w: number;
  h: number;
  x: number;
  y: number;
}

/** Shelf packer; returns false when the tiles do not fit. */
function pack(tiles: Tile[], size: number): boolean {
  const sorted = [...tiles].sort((a, b) => b.h - a.h);
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const t of sorted) {
    const w = t.w + PAD * 2;
    const h = t.h + PAD * 2;
    if (x + w > size) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    if (y + h > size) return false;
    t.x = x + PAD;
    t.y = y + PAD;
    x += w;
    rowH = Math.max(rowH, h);
  }
  return true;
}

const LOOSE = new Set(['fruit', 'bunch']);

function plan(items: AtlasInput[], size: number, density: number): Tile[] {
  const tiles: Tile[] = [];
  const tagW = Math.round(Math.min(220, density * 0.16));
  for (const { product: p, arch } of items) {
    if (arch && !LOOSE.has(p.pack)) {
      const s = buildSize(p);
      const lay = arch.label(s);
      tiles.push({
        id: p.id,
        kind: 'label',
        w: clampPx(lay.w * density),
        h: clampPx(lay.h * density),
        x: 0,
        y: 0,
      });
      tiles.push({
        id: p.id,
        kind: 'impostor',
        w: clampPx(s[0] * density * 0.5, 8, 160),
        h: clampPx(s[1] * density * 0.5, 8, 200),
        x: 0,
        y: 0,
      });
    } else {
      tiles.push({ id: p.id, kind: 'impostor', w: 8, h: 8, x: 0, y: 0 });
    }
    tiles.push({ id: p.id, kind: 'tag', w: tagW, h: Math.round(tagW * 0.5), x: 0, y: 0 });
  }
  void size;
  return tiles;
}
const clampPx = (v: number, lo = 12, hi = 900): number => Math.round(Math.min(hi, Math.max(lo, v)));

/** Dimensions the archetype mesh is built at for this product (flat packs stand up in mesh space). */
export function buildSize(p: CatalogProduct): V3 {
  const [w, h, d] = p.size;
  if (p.lay === 'flat' && (p.pack === 'pillow_chips' || p.pack === 'sachet')) return [w, d, h];
  return [w, h, d];
}

function makeCanvas(size: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(size, size);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

async function loadPhoto(url: string): Promise<ImageBitmap | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return await createImageBitmap(await r.blob());
  } catch {
    return null;
  }
}

type Frac = [number, number, number, number];
const sub = (t: Tile, f: Frac): Rect => ({
  x: t.x + f[0] * t.w,
  y: t.y + f[1] * t.h,
  w: (f[2] - f[0]) * t.w,
  h: (f[3] - f[1]) * t.h,
});

/**
 * Draws `fn` into the face rect `fRef` (the mesh's UV net at reference size) with the aspect of the
 * product's real face (`fProd` of its own layout), so a non-uniformly scaled instance shows undistorted print.
 */
function face(
  ctx: Ctx,
  t: Tile,
  fRef: Frac,
  fProd: Frac | undefined,
  layP: LabelLayout,
  fn: (r: Rect) => void,
): void {
  const r = sub(t, fRef);
  const fp = fProd ?? fRef;
  const physW = (fp[2] - fp[0]) * layP.w;
  const physH = (fp[3] - fp[1]) * layP.h;
  if (physW <= 0 || physH <= 0 || r.w < 2 || r.h < 2) return;
  const vh = (r.w * physH) / physW;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.translate(r.x, r.y);
  ctx.scale(1, r.h / vh);
  fn({ x: 0, y: 0, w: r.w, h: vh });
  ctx.restore();
}

async function drawLabel(
  ctx: Ctx,
  t: Tile,
  p: CatalogProduct,
  arch: Archetype,
  ref: V3,
): Promise<void> {
  const rnd = rngFor(p.id);
  const layR = arch.label(ref);
  const layP = arch.label(buildSize(p));
  const full: Rect = { x: t.x, y: t.y, w: t.w, h: t.h };
  // bleed the tile background into the padding (mip-map safe)
  ctx.fillStyle = p.label.bg;
  ctx.fillRect(t.x - PAD, t.y - PAD, t.w + PAD * 2, t.h + PAD * 2);
  if (arch.id === 'round_bread') return drawCrust(ctx, full, p, rnd, true);
  if (arch.id === 'loaf') return drawCrust(ctx, full, p, rnd, false);
  if (arch.id === 'tray') return drawTrayTop(ctx, full, p, rnd);
  const f = layR.faces;
  const g = layP.faces;
  const F = (k: keyof typeof f, fn: (r: Rect) => void): void => {
    const fr = f[k];
    if (fr) face(ctx, t, fr, g[k], layP, fn);
  };
  if (arch.id === 'egg_tray') {
    ctx.fillStyle = '#b9b3a6';
    ctx.fillRect(t.x, t.y, t.w, t.h);
    drawFlap(ctx, full, { ...p, label: { ...p.label, bg: '#c4beb2', fg: '#a8a296' } }, rnd);
    F('top', (r) => drawFront(ctx, { x: r.x + r.w * 0.2, y: r.y, w: r.w * 0.6, h: r.h }, p, rnd));
    F('front', (r) =>
      drawFront(
        ctx,
        { x: r.x + r.w * 0.3, y: r.y + r.h * 0.1, w: r.w * 0.4, h: r.h * 0.8 },
        p,
        rnd,
      ),
    );
    return;
  }
  if (layR.kind === 'wrap') {
    drawBack(ctx, full, p, rnd, false);
    if (f.back)
      face(ctx, t, [0.74, 0, 1, 1], [0.74, 0, 1, 1], layP, (r) => drawBack(ctx, r, p, rnd, true));
    if (f.left)
      face(ctx, t, [0, 0, 0.26, 1], [0, 0, 0.26, 1], layP, (r) => drawSide(ctx, r, p, rnd));
    F('front', (r) => drawFront(ctx, r, p, rnd));
  } else {
    if (arch.id === 'chub') {
      ctx.fillStyle = p.label.casing ?? '#b07a70';
      ctx.fillRect(t.x, t.y, t.w, t.h);
    }
    F('back', (r) => drawBack(ctx, r, p, rnd, true));
    F('left', (r) => drawSide(ctx, r, p, rnd));
    F('right', (r) => drawSide(ctx, r, p, rnd));
    F('top', (r) => drawFlap(ctx, r, p, rnd));
    F('bottom', (r) => drawFlap(ctx, r, p, rnd));
    F('front', (r) => drawFront(ctx, r, p, rnd));
  }
  const photo = p.photo ? await loadPhoto(p.photo) : null;
  if (photo && f.front) {
    const r = sub(t, f.front);
    ctx.drawImage(photo, r.x, r.y, r.w, r.h);
  }
  if (layR.kind === 'pillow') {
    // crimped seals: fine ridges at both ends
    const s = buildSize(p);
    const seal = Math.min(0.03, s[1] * 0.09) / s[1];
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (const y0 of [0, 1 - seal]) {
      const r = sub(t, [0, y0, 1, y0 + seal]);
      for (let x = r.x; x < r.x + r.w; x += 3) ctx.fillRect(x, r.y, 1, r.h);
    }
    if (p.label.metallized) {
      const gr = ctx.createLinearGradient(t.x, t.y, t.x + t.w, t.y + t.h);
      gr.addColorStop(0, 'rgba(255,255,255,0.0)');
      gr.addColorStop(0.45, 'rgba(255,255,255,0.12)');
      gr.addColorStop(0.55, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = gr;
      ctx.fillRect(t.x, t.y, t.w, t.h);
    }
  }
}

/** Front view with alpha: the far-LOD card. Copies the front face from the already drawn label. */
function drawImpostor(
  ctx: Ctx,
  canvas: CanvasImageSource,
  t: Tile,
  label: Tile | undefined,
  p: CatalogProduct,
  arch: Archetype | null,
  ref: V3 | null,
  colors: { cap: string; body: string },
): void {
  ctx.clearRect(t.x - PAD, t.y - PAD, t.w + PAD * 2, t.h + PAD * 2);
  if (!arch || !label) {
    ctx.fillStyle = colors.body;
    ctx.fillRect(t.x, t.y, t.w, t.h);
    return;
  }
  const s = buildSize(p);
  const sil = arch.silhouette(s);
  const X = (x: number): number => t.x + (x / s[0] + 0.5) * t.w;
  const Y = (y: number): number => t.y + (1 - y / s[1]) * t.h;
  ctx.save();
  ctx.beginPath();
  sil.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
  ctx.closePath();
  ctx.clip();
  const lay = arch.label(ref ?? s);
  const layP = arch.label(s);
  ctx.fillStyle = colors.body;
  ctx.fillRect(t.x, t.y, t.w, t.h);
  const front = lay.faces.front ?? lay.faces.top;
  if (front) {
    const sx = label.x + front[0] * label.w;
    const sy = label.y + front[1] * label.h;
    const sw = (front[2] - front[0]) * label.w;
    const sh = (front[3] - front[1]) * label.h;
    if (lay.kind === 'wrap') {
      // label band occupies part of the height: find it from the mesh band via the label aspect
      const bandH = Math.min(t.h, (layP.h / s[1]) * t.h);
      const bandTop = t.y + t.h * 0.42 - bandH / 2;
      ctx.drawImage(canvas, sx, sy, sw, sh, t.x, bandTop, t.w, bandH);
      ctx.fillStyle = colors.cap;
      ctx.fillRect(t.x, t.y, t.w, t.h * 0.07);
    } else if (lay.kind === 'planar') {
      ctx.drawImage(canvas, sx, sy, sw, sh * 0.3, t.x, t.y, t.w, t.h);
    } else {
      ctx.drawImage(canvas, sx, sy, sw, sh, t.x, t.y, t.w, t.h);
    }
  }
  // cylindrical / pillow shading baked into the card (the card itself is flat)
  const g = ctx.createLinearGradient(t.x, 0, t.x + t.w, 0);
  const round = lay.kind === 'wrap' || lay.kind === 'pillow';
  g.addColorStop(0, `rgba(0,0,0,${round ? 0.35 : 0.12})`);
  g.addColorStop(0.35, 'rgba(0,0,0,0)');
  g.addColorStop(0.65, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${round ? 0.4 : 0.15})`);
  ctx.fillStyle = g;
  ctx.fillRect(t.x, t.y, t.w, t.h);
  ctx.restore();
}

const yieldFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export async function buildAtlas(
  items: AtlasInput[],
  opts: {
    size: number;
    accent: string;
    colors: (p: CatalogProduct) => { cap: string; body: string };
  },
): Promise<AtlasResult> {
  await loadLabelFonts();
  let density = opts.size >= 4096 ? 1300 : 700;
  let tiles = plan(items, opts.size, density);
  while (!pack(tiles, opts.size)) {
    density *= 0.9;
    tiles = plan(items, opts.size, density);
  }
  const canvas = makeCanvas(opts.size);
  // GPU-raster canvas (a CPU-backed one measured 7 s slower). The app normally loads the content-time
  // bake of this atlas (labels/load.ts, `node content/run.mjs labels`); this path runs for
  // `?labels=runtime` or when the baked atlas is stale.
  const ctx = canvas.getContext('2d') as Ctx;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, opts.size, opts.size);
  const byKey = new Map(tiles.map((t) => [`${t.id}/${t.kind}`, t]));
  const entries = new Map<string, AtlasEntry>();
  const uv = (t: Tile): UVRect => [
    t.x / opts.size,
    t.y / opts.size,
    t.w / opts.size,
    t.h / opts.size,
  ];
  let n = 0;
  for (const it of items) {
    const p = it.product;
    const lt = byKey.get(`${p.id}/label`);
    if (lt && it.arch) await drawLabel(ctx, lt, p, it.arch, it.ref ?? buildSize(p));
    const tt = byKey.get(`${p.id}/tag`)!;
    drawPriceTag(ctx, tt, p, it.price, it.oldPrice, opts.accent);
    if (++n % 4 === 0) await yieldFrame();
  }
  for (const it of items) {
    if (++n % 24 === 0) await yieldFrame();
    const p = it.product;
    const it2 = byKey.get(`${p.id}/impostor`)!;
    drawImpostor(
      ctx,
      canvas as CanvasImageSource,
      it2,
      byKey.get(`${p.id}/label`),
      p,
      LOOSE.has(p.pack) ? null : it.arch,
      it.ref,
      opts.colors(p),
    );
    const lt = byKey.get(`${p.id}/label`);
    entries.set(p.id, {
      label: lt ? uv(lt) : null,
      impostor: uv(it2),
      tag: uv(byKey.get(`${p.id}/tag`)!),
    });
  }
  return { canvas, size: opts.size, entries, density };
}
