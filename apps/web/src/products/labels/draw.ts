/**
 * Procedural packaging print (used when a product has no photo). Goal: read as real printed
 * packaging, not a cartoon (CLAUDE.md §2, §8): real type hierarchy in OFL fonts (PT Sans, PT Sans
 * Narrow, PT Serif), small print (ingredients, nutrition table, manufacturer, batch code), a correct
 * EAN-13, restrained gradients and paper/film grain. Brand marks are invented placeholders.
 */
import { ean13FromId, ean13Modules, fnv1a } from './ean13';
import type { CatalogProduct } from '../types';

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Rect = { x: number; y: number; w: number; h: number };

export const FONTS = {
  sans: 'HvSans',
  bold: 'HvSansB',
  narrow: 'HvNarrow',
  serif: 'HvSerif',
} as const;
export const FONT_FILES: Record<string, string> = {
  HvSans: '/assets/fonts/pt-sans-regular.woff',
  HvSansB: '/assets/fonts/pt-sans-bold.woff',
  HvNarrow: '/assets/fonts/pt-sans-narrow-bold.woff',
  HvSerif: '/assets/fonts/pt-serif-bold.woff',
};
const F = (px: number, fam: string): string => `${Math.max(1, px).toFixed(1)}px ${fam}, sans-serif`;

// ------------------------------------------------------------------------------------------------
// colour

type RGB = [number, number, number];
export const hex = (h: string): RGB => {
  const s = h.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};
const css = (c: RGB, a = 1): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const luma = (c: RGB): number => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
const WHITE: RGB = [246, 245, 241];
const INK: RGB = [28, 28, 30];

/** Seeded PRNG per product so labels are stable between loads. */
export function rngFor(id: string): () => number {
  let a = fnv1a(id) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------------------------------------
// text helpers

function fitFont(
  ctx: Ctx,
  text: string,
  fam: string,
  maxW: number,
  maxH: number,
  spacing = 0,
): number {
  let px = maxH;
  ctx.font = F(px, fam);
  const w = ctx.measureText(text).width + spacing * px * text.length;
  if (w > maxW) px *= maxW / w;
  return Math.max(1, px);
}

function text(
  ctx: Ctx,
  s: string,
  x: number,
  y: number,
  px: number,
  fam: string,
  color: string,
  align: CanvasTextAlign = 'left',
  base: CanvasTextBaseline = 'alphabetic',
): void {
  ctx.font = F(px, fam);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillText(s, x, y);
}

/** Paragraph of small print, wrapped to width; returns the y after the last line. */
function para(
  ctx: Ctx,
  s: string,
  x: number,
  y: number,
  w: number,
  px: number,
  color: string,
  maxY: number,
  fam: string = FONTS.sans,
): number {
  ctx.font = F(px, fam);
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const words = s.split(' ');
  let line = '';
  for (const wd of words) {
    const t = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(t).width > w && line) {
      if (y + px > maxY) return y;
      ctx.fillText(line, x, y);
      y += px * 1.18;
      line = wd;
    } else line = t;
  }
  if (line && y + px <= maxY) {
    ctx.fillText(line, x, y);
    y += px * 1.18;
  }
  return y;
}

// ------------------------------------------------------------------------------------------------
// content per category (demo microcopy, uz)

const INGREDIENTS: Record<string, string> = {
  dairy:
    "Tarkibi: normallashtirilgan sigir suti, sut achitqi. GMO saqlamaydi. Saqlash sharoiti: +2...+6 °C haroratda. Ochilgandan so'ng 48 soat ichida iste'mol qiling.",
  drinks:
    'Tarkibi: tayyorlangan ichimlik suvi, meva sharbati konsentrati, shakar, limon kislotasi (E330), tabiiy aromatizator. Salqin joyda saqlang.',
  grocery:
    "Tarkibi: 100% tabiiy mahsulot. Quruq, salqin joyda, +25 °C dan yuqori bo'lmagan haroratda va havo namligi 70% dan oshmagan sharoitda saqlang.",
  sweets:
    "Tarkibi: shakar, bug'doy uni, o'simlik yog'i, kakao kukuni, sut kukuni, emulgator (soya lesitini), tuz, aromatizator. Tarkibida gluten bor.",
  'tea-coffee':
    'Tarkibi: 100% tabiiy mahsulot. Tayyorlash usuli: 200 ml qaynoq suvga 1 paket yoki 2 g mahsulot soling, 3-5 daqiqa damlang.',
  household:
    "Tarkibi: 5-15% anion SFM, <5% noion SFM, fosfonatlar, ferment, xushbo'ylantiruvchi. Bolalar qo'li yetmaydigan joyda saqlang. Ko'zga tushsa, suv bilan yuving.",
  meat: "Tarkibi: go'sht, tuz, ziravorlar. Saqlash sharoiti: 0...+4 °C haroratda. Iste'mol qilishdan oldin termik ishlov bering.",
  bakery:
    "Tarkibi: bug'doy uni, suv, xamirturush, tuz, shakar, o'simlik yog'i. Quruq joyda saqlang.",
  produce: '',
};
const NUTR: [string, string][] = [
  ['Energiya', 'kkal'],
  ['Oqsillar', 'g'],
  ["Yog'lar", 'g'],
  ['Uglevodlar', 'g'],
];

function netAmount(p: CatalogProduct): string {
  const m = /(\d+(?:[.,]\d+)?\s?(?:l|ml|g|kg|dona|paket|rulon))\b/i.exec(
    `${p.name.uz} ${p.label.sub}`,
  );
  return m ? m[1]!.replace('.', ',') : p.label.sub;
}

// ------------------------------------------------------------------------------------------------
// texture overlays

let grainCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
function grain(): OffscreenCanvas | HTMLCanvasElement {
  if (grainCanvas) return grainCanvas;
  const N = 128;
  const c =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(N, N)
      : Object.assign(document.createElement('canvas'), { width: N, height: N });
  const g = c.getContext('2d') as Ctx;
  const img = g.createImageData(N, N);
  let s = 12345;
  for (let i = 0; i < N * N; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const v = 118 + ((s >> 8) % 20) - ((s >> 16) % 20);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  grainCanvas = c;
  return c;
}

/** Paper fibres / film speckle: soft-light noise, plus fibres for paper. */
function texture(ctx: Ctx, r: Rect, kind: 'paper' | 'film' | 'carton', rnd: () => number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  const pat = ctx.createPattern(grain() as CanvasImageSource, 'repeat');
  if (pat) {
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = kind === 'film' ? 0.25 : 0.55;
    ctx.fillStyle = pat;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  if (kind !== 'film') {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = kind === 'paper' ? 0.08 : 0.04;
    ctx.strokeStyle = '#7a6a50';
    ctx.lineWidth = 0.6;
    const n = Math.min(400, (r.w * r.h) / 300);
    for (let i = 0; i < n; i++) {
      const x = r.x + rnd() * r.w;
      const y = r.y + rnd() * r.h;
      const a = rnd() * Math.PI;
      const l = 2 + rnd() * 6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Subtle print gradient (lighter top-left), never a flat fill. */
function bgFill(ctx: Ctx, r: Rect, c: RGB): void {
  const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.6, r.y + r.h);
  g.addColorStop(0, css(mix(c, [255, 255, 255], 0.07)));
  g.addColorStop(1, css(mix(c, [0, 0, 0], 0.07)));
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

// ------------------------------------------------------------------------------------------------
// panels

export function barcode(ctx: Ctx, id: string, x: number, y: number, w: number, h: number): void {
  const code = ean13FromId(id);
  const mods = ean13Modules(code);
  const qz = 7;
  const mw = w / (95 + 2 * qz);
  ctx.fillStyle = '#fbfbf8';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#141414';
  const digitH = Math.max(3, h * 0.16);
  for (let i = 0; i < 95; i++) {
    if (mods[i] !== '1') continue;
    const guard = i < 3 || (i >= 45 && i < 50) || i >= 92;
    ctx.fillRect(
      x + (qz + i) * mw,
      y + h * 0.05,
      mw * 1.02,
      h * 0.95 - (guard ? digitH * 0.5 : digitH),
    );
  }
  if (digitH >= 3) {
    ctx.font = F(digitH, FONTS.sans);
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'center';
    ctx.fillText(code[0]!, x + qz * mw * 0.5, y + h);
    ctx.fillText(code.slice(1, 7), x + (qz + 3 + 21) * mw, y + h);
    ctx.fillText(code.slice(7), x + (qz + 50 + 21) * mw, y + h);
  }
}

function brandMark(
  ctx: Ctx,
  p: CatalogProduct,
  cx: number,
  cy: number,
  w: number,
  fg: RGB,
  onDark: boolean,
): void {
  const b = p.label.brand;
  if (!b) return;
  const px = fitFont(ctx, b, FONTS.serif, w, w * 0.16);
  const col = onDark ? css(mix(fg, WHITE, 0.15)) : css(mix(fg, INK, 0.35));
  ctx.save();
  ctx.font = F(px, FONTS.serif);
  const tw = ctx.measureText(b).width;
  // oval badge outline, like a printed logo lock-up
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(0.6, px * 0.07);
  ctx.beginPath();
  ctx.ellipse(cx, cy - px * 0.33, tw * 0.62, px * 0.85, 0, 0, Math.PI * 2);
  ctx.stroke();
  text(ctx, b, cx, cy, px, FONTS.serif, col, 'center');
  ctx.restore();
}

/** Decorative device per category: restrained, print-like (no mascots, no outlines). */
function device(ctx: Ctx, p: CatalogProduct, r: Rect, fg: RGB, bg: RGB, rnd: () => number): void {
  const cat = p.category;
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  const lowY = r.y + r.h * 0.6;
  if (p.label.style === 'premium') {
    ctx.strokeStyle = css(fg, 0.85);
    ctx.lineWidth = Math.max(0.6, r.w * 0.008);
    ctx.strokeRect(r.x + r.w * 0.06, r.y + r.h * 0.04, r.w * 0.88, r.h * 0.92);
    ctx.lineWidth *= 0.5;
    ctx.strokeRect(r.x + r.w * 0.08, r.y + r.h * 0.05, r.w * 0.84, r.h * 0.9);
  } else {
    // flowing band across the lower part
    const g = ctx.createLinearGradient(r.x, lowY, r.x + r.w, lowY + r.h * 0.3);
    g.addColorStop(0, css(fg));
    g.addColorStop(1, css(mix(fg, INK, 0.25)));
    ctx.fillStyle = g;
    const amp = r.h * (0.04 + rnd() * 0.04);
    ctx.beginPath();
    ctx.moveTo(r.x, lowY + amp);
    ctx.bezierCurveTo(
      r.x + r.w * 0.35,
      lowY - amp,
      r.x + r.w * 0.65,
      lowY + amp * 2,
      r.x + r.w,
      lowY - amp * 0.5,
    );
    ctx.lineTo(r.x + r.w, r.y + r.h);
    ctx.lineTo(r.x, r.y + r.h);
    ctx.closePath();
    ctx.fill();
    // thin accent line above the band
    ctx.strokeStyle = css(mix(fg, bg, 0.55));
    ctx.lineWidth = Math.max(0.6, r.h * 0.006);
    ctx.beginPath();
    ctx.moveTo(r.x, lowY + amp - r.h * 0.025);
    ctx.bezierCurveTo(
      r.x + r.w * 0.35,
      lowY - amp - r.h * 0.025,
      r.x + r.w * 0.65,
      lowY + amp * 2 - r.h * 0.025,
      r.x + r.w,
      lowY - amp * 0.5 - r.h * 0.025,
    );
    ctx.stroke();
  }
  // category motif in the upper-middle area, low contrast
  const cx = r.x + r.w * 0.5;
  const cy = r.y + r.h * 0.52;
  const R = Math.min(r.w, r.h) * 0.22;
  if (cat === 'dairy') {
    const g = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R * 1.3);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 1.4, R * 0.75, -0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (cat === 'drinks' && p.pack !== 'can') {
    const fruit = mix(fg, [230, 150, 60], 0.35);
    const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.05, cx, cy, R);
    g.addColorStop(0, css(mix(fruit, WHITE, 0.45)));
    g.addColorStop(0.7, css(fruit));
    g.addColorStop(1, css(mix(fruit, INK, 0.3)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.9, 0, Math.PI * 2);
    ctx.fill();
  } else if (cat === 'grocery' || cat === 'tea-coffee') {
    ctx.fillStyle = css(mix(fg, bg, 0.7), 0.7);
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * R * 1.2;
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(a) * d,
        cy + Math.sin(a) * d * 0.6,
        R * 0.09,
        R * 0.05,
        rnd() * 3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else if (cat === 'household') {
    for (let i = 0; i < 9; i++) {
      const rr = R * (0.12 + rnd() * 0.3);
      const x = cx + (rnd() - 0.5) * R * 2.4;
      const y = cy + (rnd() - 0.5) * R * 1.2;
      const g = ctx.createRadialGradient(x - rr * 0.4, y - rr * 0.4, 0, x, y, rr);
      g.addColorStop(0, 'rgba(255,255,255,0.75)');
      g.addColorStop(0.8, 'rgba(255,255,255,0.15)');
      g.addColorStop(1, 'rgba(255,255,255,0.35)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Main display panel. */
export function drawFront(ctx: Ctx, r: Rect, p: CatalogProduct, rnd: () => number): void {
  const bg = hex(p.label.bg);
  const fg = hex(p.label.fg);
  const dark = luma(bg) < 0.4;
  bgFill(ctx, r, bg);
  device(ctx, p, r, fg, bg, rnd);
  const portrait = r.h > r.w * 1.15;
  const pad = r.w * 0.07;
  const inner = r.w - pad * 2;
  // brand at the top
  brandMark(ctx, p, r.x + r.w / 2, r.y + r.h * (portrait ? 0.11 : 0.2), inner * 0.62, fg, dark);
  // title
  const title = p.label.title;
  const ty = r.y + r.h * (portrait ? 0.36 : 0.5);
  const tpx = fitFont(ctx, title, FONTS.narrow, inner, r.h * (portrait ? 0.16 : 0.26));
  const titleCol = dark ? css(mix(fg, WHITE, 0.1)) : css(mix(fg, INK, 0.15));
  text(ctx, title, r.x + r.w / 2, ty, tpx, FONTS.narrow, titleCol, 'center');
  // sub line (fat %, flavour) under the title
  const spx = fitFont(ctx, p.label.sub, FONTS.bold, inner * 0.8, tpx * 0.42);
  text(
    ctx,
    p.label.sub,
    r.x + r.w / 2,
    ty + spx * 1.35,
    spx,
    FONTS.bold,
    dark ? css(WHITE, 0.85) : css(mix(fg, INK, 0.4)),
    'center',
  );
  // russian name, small
  const rpx = fitFont(ctx, p.name.ru, FONTS.sans, inner, tpx * 0.24);
  text(
    ctx,
    p.name.ru,
    r.x + r.w / 2,
    ty + spx * 1.35 + rpx * 1.7,
    rpx,
    FONTS.sans,
    dark ? css(WHITE, 0.7) : css(INK, 0.65),
    'center',
  );
  // net amount, bottom right, on the band
  const amt = netAmount(p);
  const apx = fitFont(ctx, amt, FONTS.bold, inner * 0.45, r.h * (portrait ? 0.07 : 0.12));
  const onBand = p.label.style !== 'premium';
  text(
    ctx,
    amt,
    r.x + r.w - pad,
    r.y + r.h - pad * 0.9,
    apx,
    FONTS.bold,
    onBand ? css(WHITE, 0.95) : css(fg),
    'right',
  );
  // small claims, bottom left
  const claim =
    p.category === 'dairy' ? 'Tabiiy' : p.category === 'household' ? 'Samarali' : 'Sifat kafolati';
  const cpx = Math.max(2, apx * 0.42);
  text(
    ctx,
    claim,
    r.x + pad,
    r.y + r.h - pad * 0.9,
    cpx,
    FONTS.bold,
    onBand ? css(WHITE, 0.85) : css(fg, 0.85),
    'left',
  );
  texture(
    ctx,
    r,
    p.material === 'paper' || p.material === 'carton'
      ? p.material === 'paper'
        ? 'paper'
        : 'carton'
      : 'film',
    rnd,
  );
}

/** Information panel: ingredients, nutrition table, barcode, manufacturer, batch print. */
export function drawBack(
  ctx: Ctx,
  r: Rect,
  p: CatalogProduct,
  rnd: () => number,
  withBarcode = true,
): void {
  const bg = hex(p.label.bg);
  const fg = hex(p.label.fg);
  bgFill(ctx, r, bg);
  const dark = luma(bg) < 0.4;
  const ink = dark ? css(WHITE, 0.82) : css(INK, 0.85);
  const pad = Math.max(2, r.w * 0.06);
  const w = r.w - pad * 2;
  // header strip
  ctx.fillStyle = css(fg);
  ctx.fillRect(r.x, r.y, r.w, r.h * 0.08);
  const hp = fitFont(ctx, p.label.title, FONTS.narrow, w, r.h * 0.06);
  text(ctx, p.label.title, r.x + pad, r.y + r.h * 0.065, hp, FONTS.narrow, css(WHITE, 0.95));
  const px = Math.max(2.2, Math.min(r.w, r.h) * 0.045);
  let y = r.y + r.h * 0.11;
  y = para(
    ctx,
    INGREDIENTS[p.category] ?? INGREDIENTS.grocery!,
    r.x + pad,
    y,
    w,
    px,
    ink,
    r.y + r.h * 0.45,
  );
  // nutrition table
  y += px * 0.6;
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(0.5, px * 0.1);
  ctx.strokeRect(r.x + pad, y, w, px * 1.3 * (NUTR.length + 1));
  text(ctx, '100 g mahsulotda:', r.x + pad + px * 0.4, y + px * 1.05, px, FONTS.bold, ink);
  for (let i = 0; i < NUTR.length; i++) {
    const yy = y + px * 1.3 * (i + 1);
    ctx.beginPath();
    ctx.moveTo(r.x + pad, yy);
    ctx.lineTo(r.x + pad + w, yy);
    ctx.stroke();
    const v =
      i === 0 ? String(40 + Math.floor(rnd() * 480)) : (rnd() * 30).toFixed(1).replace('.', ',');
    text(ctx, NUTR[i]![0], r.x + pad + px * 0.4, yy + px * 1.05, px, FONTS.sans, ink);
    text(
      ctx,
      `${v} ${NUTR[i]![1]}`,
      r.x + pad + w - px * 0.4,
      yy + px * 1.05,
      px,
      FONTS.sans,
      ink,
      'right',
    );
  }
  y += px * 1.3 * (NUTR.length + 1) + px * 0.8;
  para(
    ctx,
    `Ishlab chiqaruvchi: "${p.label.brand ?? 'Demo'}" MChJ, Toshkent sh., O'zbekiston. Ishonch telefoni: +998 71 200-00-00`,
    r.x + pad,
    y,
    w,
    px * 0.85,
    ink,
    r.y + r.h * 0.78,
  );
  if (withBarcode) {
    const bw = Math.min(w * 0.75, r.h * 0.3);
    const bh = bw * 0.55;
    if (bw > 14) barcode(ctx, p.id, r.x + r.w - pad - bw, r.y + r.h - pad - bh, bw, bh);
    // recycling mark
    const rr = Math.min(bh * 0.4, w * 0.12);
    const rx = r.x + pad + rr;
    const ry = r.y + r.h - pad - rr * 1.1;
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(0.5, rr * 0.12);
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
      ctx[k ? 'lineTo' : 'moveTo'](rx + Math.cos(a) * rr, ry + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.stroke();
    text(
      ctx,
      p.material === 'pet' ? '1' : p.material === 'hdpe' ? '2' : '5',
      rx,
      ry + rr * 0.35,
      rr * 0.8,
      FONTS.bold,
      ink,
      'center',
    );
  }
  // batch / date code in dot-matrix-like print
  const d = `${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}.12.26  L${1 + Math.floor(rnd() * 4)} ${String(Math.floor(rnd() * 24)).padStart(2, '0')}:${String(Math.floor(rnd() * 60)).padStart(2, '0')}`;
  text(
    ctx,
    d,
    r.x + pad,
    r.y + r.h * 0.84,
    px * 0.9,
    FONTS.bold,
    dark ? css(WHITE, 0.7) : 'rgba(30,30,34,0.7)',
  );
  texture(
    ctx,
    r,
    p.material === 'paper' ? 'paper' : p.material === 'carton' ? 'carton' : 'film',
    rnd,
  );
}

/** Narrow side panel: vertical title + amount. */
export function drawSide(ctx: Ctx, r: Rect, p: CatalogProduct, rnd: () => number): void {
  const bg = hex(p.label.bg);
  const fg = hex(p.label.fg);
  bgFill(ctx, r, bg);
  ctx.fillStyle = css(fg);
  ctx.fillRect(r.x, r.y + r.h * 0.72, r.w, r.h * 0.28);
  ctx.save();
  ctx.translate(r.x + r.w / 2, r.y + r.h * 0.4);
  ctx.rotate(-Math.PI / 2);
  const px = fitFont(ctx, p.label.title, FONTS.narrow, r.h * 0.6, r.w * 0.5);
  text(
    ctx,
    p.label.title,
    0,
    px * 0.35,
    px,
    FONTS.narrow,
    luma(bg) < 0.4 ? css(WHITE) : css(mix(fg, INK, 0.2)),
    'center',
  );
  ctx.restore();
  texture(
    ctx,
    r,
    p.material === 'paper' ? 'paper' : p.material === 'carton' ? 'carton' : 'film',
    rnd,
  );
}

/** Top/bottom flaps: plain print with a fold line and a batch code. */
export function drawFlap(ctx: Ctx, r: Rect, p: CatalogProduct, rnd: () => number): void {
  bgFill(ctx, r, mix(hex(p.label.bg), hex(p.label.fg), 0.12));
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = Math.max(0.5, r.h * 0.03);
  ctx.beginPath();
  ctx.moveTo(r.x, r.y + r.h / 2);
  ctx.lineTo(r.x + r.w, r.y + r.h / 2);
  ctx.stroke();
  texture(ctx, r, 'carton', rnd);
}

// ------------------------------------------------------------------------------------------------
// food surfaces (bread crust, tray content)

export function drawCrust(
  ctx: Ctx,
  r: Rect,
  p: CatalogProduct,
  rnd: () => number,
  planar: boolean,
): void {
  const darkCrust = p.label.crust === 'dark';
  const base: RGB = darkCrust ? [92, 62, 42] : [186, 128, 64];
  const top: RGB = darkCrust ? [70, 45, 30] : [150, 92, 42];
  const pale: RGB = darkCrust ? [120, 92, 70] : [214, 172, 112];
  if (planar) {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const R = Math.min(r.w, r.h) / 2;
    ctx.fillStyle = css(pale);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    const g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R);
    g.addColorStop(0, css(mix(pale, base, 0.4)));
    g.addColorStop(0.55, css(mix(pale, base, 0.5)));
    g.addColorStop(0.68, css(top));
    g.addColorStop(0.86, css(base));
    g.addColorStop(1, css(mix(base, pale, 0.4)));
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // stamped centre (chekich): rings of pricks
    ctx.fillStyle = css(mix(top, INK, 0.35), 0.7);
    for (let ring = 1; ring <= 4; ring++) {
      const rr = R * 0.12 * ring;
      const n = 8 * ring;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + ring;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(a) * rr,
          cy + Math.sin(a) * rr,
          Math.max(0.6, R * 0.012),
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    // sesame / nigella seeds
    for (let i = 0; i < 140; i++) {
      const a = rnd() * Math.PI * 2;
      const d = R * (0.05 + Math.sqrt(rnd()) * 0.55);
      ctx.fillStyle = rnd() < 0.7 ? 'rgba(238,220,180,0.9)' : 'rgba(30,26,24,0.85)';
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(a) * d,
        cy + Math.sin(a) * d,
        R * 0.014,
        R * 0.007,
        rnd() * 3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else {
    const g = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
    g.addColorStop(0, css(mix(base, pale, 0.3)));
    g.addColorStop(0.2, css(top));
    g.addColorStop(0.5, css(base));
    g.addColorStop(0.8, css(top));
    g.addColorStop(1, css(mix(base, pale, 0.3)));
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // blotches of browning
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = css(rnd() < 0.5 ? mix(top, INK, 0.2) : pale, 0.18);
      ctx.beginPath();
      ctx.ellipse(
        r.x + rnd() * r.w,
        r.y + rnd() * r.h,
        r.w * 0.05 * rnd() + 1,
        r.h * 0.03 * rnd() + 1,
        rnd() * 3,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  // flour dust and pores
  for (let i = 0; i < (r.w * r.h) / 30; i++) {
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(250,240,220,0.25)' : 'rgba(60,35,20,0.18)';
    ctx.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, 1, 1);
  }
}

const MEAT: Record<
  string,
  { base: RGB; fat: RGB; kind: 'marbled' | 'fibre' | 'mince' | 'slices' | 'skin' }
> = {
  beef: { base: [132, 34, 36], fat: [232, 214, 196], kind: 'marbled' },
  lamb: { base: [150, 52, 52], fat: [236, 226, 210], kind: 'marbled' },
  chicken: { base: [226, 170, 150], fat: [240, 214, 190], kind: 'fibre' },
  chicken_whole: { base: [232, 196, 160], fat: [244, 222, 190], kind: 'skin' },
  mince: { base: [150, 46, 48], fat: [230, 190, 180], kind: 'mince' },
  ham: { base: [216, 132, 130], fat: [240, 210, 200], kind: 'slices' },
  cheese: { base: [236, 196, 92], fat: [246, 222, 140], kind: 'slices' },
};

/** Tray content seen through the film + a printed weight sticker. */
export function drawTrayTop(ctx: Ctx, r: Rect, p: CatalogProduct, rnd: () => number): void {
  const m = MEAT[p.label.content ?? 'beef'] ?? MEAT.beef!;
  ctx.fillStyle = css(m.base);
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const n = (r.w * r.h) / 40;
  if (m.kind === 'marbled') {
    ctx.strokeStyle = css(m.fat, 0.55);
    for (let i = 0; i < 40; i++) {
      ctx.lineWidth = 0.5 + rnd() * 2.2;
      ctx.beginPath();
      let x = r.x + rnd() * r.w;
      let y = r.y + rnd() * r.h;
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * r.w * 0.15;
        y += (rnd() - 0.3) * r.h * 0.12;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  } else if (m.kind === 'fibre' || m.kind === 'skin') {
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = css(rnd() < 0.5 ? m.fat : mix(m.base, INK, 0.12), 0.25);
      ctx.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, 1 + rnd() * 6, 1);
    }
  } else if (m.kind === 'mince') {
    for (let i = 0; i < n * 0.6; i++) {
      ctx.fillStyle = css(rnd() < 0.3 ? m.fat : mix(m.base, INK, rnd() * 0.3), 0.6);
      ctx.beginPath();
      ctx.arc(r.x + rnd() * r.w, r.y + rnd() * r.h, 0.6 + rnd() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = css(mix(m.base, m.fat, rnd() * 0.3));
      ctx.strokeStyle = css(mix(m.base, INK, 0.2), 0.6);
      ctx.beginPath();
      ctx.ellipse(
        r.x + r.w * (0.25 + (i % 3) * 0.25),
        r.y + r.h * (0.35 + Math.floor(i / 3) * 0.3),
        r.w * 0.22,
        r.h * 0.22,
        rnd(),
        0,
        Math.PI * 2,
      );
      ctx.fill();
      ctx.stroke();
    }
  }
  // film sheen
  const g = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.5, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.06)');
  ctx.fillStyle = g;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // sticker
  const sw = r.w * 0.42;
  const sh = r.h * 0.34;
  const sx = r.x + r.w - sw - r.w * 0.05;
  const sy = r.y + r.h - sh - r.h * 0.06;
  const sr: Rect = { x: sx, y: sy, w: sw, h: sh };
  bgFill(ctx, sr, hex(p.label.bg));
  ctx.fillStyle = p.label.fg;
  ctx.fillRect(sx, sy, sw, sh * 0.22);
  const tp = fitFont(ctx, p.label.title, FONTS.narrow, sw * 0.9, sh * 0.18);
  text(ctx, p.label.title, sx + sw * 0.05, sy + sh * 0.18, tp, FONTS.narrow, '#fbfbf8');
  const bp = fitFont(ctx, p.label.sub, FONTS.bold, sw * 0.5, sh * 0.16);
  text(ctx, p.label.sub, sx + sw * 0.05, sy + sh * 0.45, bp, FONTS.bold, '#222');
  para(
    ctx,
    'Saqlash: 0...+4 °C. Qadoqlangan sana: 12.12.26',
    sx + sw * 0.05,
    sy + sh * 0.5,
    sw * 0.5,
    Math.max(2, sh * 0.07),
    '#333',
    sy + sh,
  );
  if (sw * 0.42 > 12) barcode(ctx, p.id, sx + sw * 0.55, sy + sh * 0.35, sw * 0.42, sh * 0.55);
}

// ------------------------------------------------------------------------------------------------
// price tag on the shelf rail

export function drawPriceTag(
  ctx: Ctx,
  r: Rect,
  p: CatalogProduct,
  price: number,
  oldPrice: number | null,
  accent: string,
): void {
  const promo = oldPrice !== null;
  ctx.fillStyle = promo ? accent : '#f7f7f4';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const ink = '#1d1d1f';
  const pad = r.w * 0.05;
  const name = p.name.uz;
  const npx = fitFont(ctx, name, FONTS.bold, r.w - pad * 2, r.h * 0.15);
  text(ctx, name, r.x + pad, r.y + r.h * 0.2, npx, FONTS.bold, ink);
  text(ctx, p.name.ru, r.x + pad, r.y + r.h * 0.34, npx * 0.85, FONTS.sans, '#444');
  const ps = price.toLocaleString('ru-RU').replace(/\s/g, ' ');
  const ppx = fitFont(ctx, ps, FONTS.narrow, r.w * 0.62, r.h * 0.42);
  text(ctx, ps, r.x + r.w - pad - r.w * 0.16, r.y + r.h * 0.84, ppx, FONTS.narrow, ink, 'right');
  text(ctx, "so'm", r.x + r.w - pad, r.y + r.h * 0.84, r.h * 0.12, FONTS.bold, ink, 'right');
  text(
    ctx,
    `1 ${p.unit}`,
    r.x + r.w - pad,
    r.y + r.h * 0.6,
    r.h * 0.1,
    FONTS.sans,
    '#444',
    'right',
  );
  if (promo) {
    const os = oldPrice.toLocaleString('ru-RU').replace(/\s/g, ' ');
    const opx = r.h * 0.16;
    text(ctx, os, r.x + pad, r.y + r.h * 0.62, opx, FONTS.bold, '#333');
    ctx.font = F(opx, FONTS.bold);
    const w = ctx.measureText(os).width;
    ctx.strokeStyle = '#333';
    ctx.lineWidth = Math.max(1, opx * 0.1);
    ctx.beginPath();
    ctx.moveTo(r.x + pad, r.y + r.h * 0.62 - opx * 0.3);
    ctx.lineTo(r.x + pad + w, r.y + r.h * 0.62 - opx * 0.35);
    ctx.stroke();
  }
  const bw = r.w * 0.3;
  barcode(ctx, p.id, r.x + pad, r.y + r.h * 0.7, bw, r.h * 0.24);
  text(ctx, 'DEMO', r.x + pad + bw + r.w * 0.02, r.y + r.h * 0.92, r.h * 0.08, FONTS.bold, '#666');
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
}
