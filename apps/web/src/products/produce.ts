/**
 * Loose produce (CLAUDE.md §8): procedural fruit/vegetable meshes with vertex colour (+ cavity AO in
 * alpha), irregular silhouettes from seeded noise. One mesh per shape and LOD; per-instance tint,
 * size and rotation randomise every unit, so piles never look cloned.
 * Mesh space: Y up, bottom at y=0, centred on X/Z, built at the catalog size.
 */
import type { V3 } from './archetypes';

export interface ProduceMesh {
  pos: number[];
  col: number[];
  idx: number[];
}

export interface ProduceShape {
  build(size: V3, lod: 0 | 1): ProduceMesh;
  /** Perceptual roughness of the skin. */
  rough: number;
  /** Lies on its side in piles (long vegetables). */
  lying?: boolean;
  /** Per-instance tint palette (sRGB multipliers around 1). */
  tints: string[];
}

// ------------------------------------------------------------------------------------------------
// helpers

const srgb = (h: string): V3 => {
  const s = h.replace('#', '');
  const f = (i: number): number => {
    const c = parseInt(s.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [f(0), f(2), f(4)];
};
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

function hash3(x: number, y: number, z: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Smooth value noise in [-1, 1]. */
export function vnoise(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const c = (i: number, j: number, k: number): number => hash3(xi + i, yi + j, zi + k, seed);
  const x00 = c(0, 0, 0) + (c(1, 0, 0) - c(0, 0, 0)) * u;
  const x10 = c(0, 1, 0) + (c(1, 1, 0) - c(0, 1, 0)) * u;
  const x01 = c(0, 0, 1) + (c(1, 0, 1) - c(0, 0, 1)) * u;
  const x11 = c(0, 1, 1) + (c(1, 1, 1) - c(0, 1, 1)) * u;
  const y0 = x00 + (x10 - x00) * v;
  const y1 = x01 + (x11 - x01) * v;
  return (y0 + (y1 - y0) * w) * 2 - 1;
}

interface BlobSpec {
  rings: number;
  segs: number;
  /** Radius scale along the axis, t in [0,1] bottom->top. */
  r(t: number): number;
  /** Height of ring t as a fraction of H (default (1-cos(pi t))/2). */
  y?(t: number): number;
  /** Extra radial factor per vertex (lobes, bumps). */
  bump?(th: number, t: number, n: number): number;
  /** Colour + cavity (alpha) per vertex. */
  color(th: number, t: number, n: number): [number, number, number, number];
  noiseScale?: number;
  noiseAmp?: number;
  seed?: number;
}

/** Closed lathe-like blob (single pole vertices, no seams) of radii w/2, d/2 and height h. */
function blob(out: ProduceMesh, s: V3, b: BlobSpec, offset: V3 = [0, 0, 0]): void {
  const [W, H, D] = s;
  const base = out.pos.length / 3;
  const ns = b.noiseScale ?? 3;
  const na = b.noiseAmp ?? 0.05;
  const seed = b.seed ?? 1;
  const yAt = b.y ?? ((t: number) => (1 - Math.cos(Math.PI * t)) / 2);
  const push = (x: number, y: number, z: number, c: [number, number, number, number]): void => {
    out.pos.push(x + offset[0], y + offset[1], z + offset[2]);
    out.col.push(...c);
  };
  // bottom pole
  push(0, yAt(0) * H, 0, b.color(0, 0, 0));
  for (let i = 1; i < b.rings; i++) {
    const t = i / b.rings;
    for (let j = 0; j < b.segs; j++) {
      const th = (j / b.segs) * Math.PI * 2;
      const cx = Math.cos(th);
      const cz = Math.sin(th);
      const n = vnoise(cx * ns + 7, t * ns * 1.3, cz * ns, seed);
      const r = Math.max(0, b.r(t)) * (1 + n * na) * (b.bump ? b.bump(th, t, n) : 1);
      push(cx * r * (W / 2), yAt(t) * H, cz * r * (D / 2), b.color(th, t, n));
    }
  }
  push(0, yAt(1) * H, 0, b.color(0, 1, 0));
  const top = out.pos.length / 3 - 1;
  const S = b.segs;
  const ring = (i: number, j: number): number => base + 1 + (i - 1) * S + (j % S);
  for (let j = 0; j < S; j++) out.idx.push(base, ring(1, j + 1), ring(1, j));
  for (let i = 1; i < b.rings - 1; i++)
    for (let j = 0; j < S; j++) {
      const a = ring(i, j);
      const bb = ring(i, j + 1);
      const c = ring(i + 1, j);
      const d = ring(i + 1, j + 1);
      out.idx.push(a, bb, d, a, d, c);
    }
  for (let j = 0; j < S; j++) out.idx.push(top, ring(b.rings - 1, j), ring(b.rings - 1, j + 1));
}

const empty = (): ProduceMesh => ({ pos: [], col: [], idx: [] });
const RES = (lod: 0 | 1, hi: [number, number], lo: [number, number]): { rings: number; segs: number } =>
  lod ? { rings: lo[0], segs: lo[1] } : { rings: hi[0], segs: hi[1] };

/** Sphere heights with stem/blossom-end cavities pulled in at the poles. */
const dimpled = (dTop: number, dBot: number) => (t: number): number => {
  const y = (1 - Math.cos(Math.PI * t)) / 2;
  const sm = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  return y - dTop * sm((t - 0.82) / 0.18) + dBot * sm((0.18 - t) / 0.18);
};

function round(
  colorFn: BlobSpec['color'],
  o: { r?: (t: number) => number; y?: (t: number) => number; bump?: BlobSpec['bump']; na?: number; ns?: number; hi?: [number, number] } = {},
) {
  return (s: V3, lod: 0 | 1): ProduceMesh => {
    const m = empty();
    blob(m, s, {
      ...RES(lod, o.hi ?? [9, 14], [5, 8]),
      r: o.r ?? ((t) => Math.sin(Math.PI * t)),
      y: o.y,
      bump: o.bump,
      color: colorFn,
      noiseAmp: o.na ?? 0.05,
      noiseScale: o.ns ?? 3,
    });
    return m;
  };
}

const C = (h: string, a = 1): [number, number, number, number] => [...srgb(h), a];
const mixC = (a: string, b: string, t: number, ao = 1): [number, number, number, number] => [...lerp3(srgb(a), srgb(b), clamp01(t)), ao];
/** Cavity darkening near the poles. */
const poleAO = (t: number, k = 0.1): number => 0.72 + 0.28 * clamp01(Math.min(t, 1 - t) / k);

// ------------------------------------------------------------------------------------------------
// shapes

export const PRODUCE: Record<string, ProduceShape> = {
  apple: {
    rough: 0.36,
    tints: ['#ffffff', '#f2e4dc', '#ffe9d0', '#e8d4d0'],
    build: round((th, t, n) => {
      const blush = clamp01(0.55 + 0.45 * Math.sin(th * 1.0 + 0.8) + n * 0.6);
      const streak = 0.5 + 0.5 * Math.sin(th * 23 + n * 6);
      const c = mixC('#c7a64a', '#9a2a22', blush * (0.75 + 0.25 * streak));
      if (t > 0.93) return mixC('#5a4a2a', '#9a2a22', 0.3, 0.7);
      c[3] = poleAO(t, 0.14);
      return c;
    }, { y: dimpled(0.12, 0.06), na: 0.04 }),
  },
  tomato: {
    rough: 0.24,
    tints: ['#ffffff', '#ffe8de', '#f4dcd4'],
    build: round((_th, t, n) => {
      if (t > 0.95) return C('#4f6a2a', 0.8);
      const c = mixC('#b8301c', '#c94a22', 0.4 + n * 0.5);
      c[3] = poleAO(t, 0.12);
      return c;
    }, { y: dimpled(0.1, 0.02), bump: (th, t) => 1 + 0.035 * Math.cos(th * 5) * Math.sin(Math.PI * t), na: 0.03 }),
  },
  orange: {
    rough: 0.55,
    tints: ['#ffffff', '#fff0dc', '#ffe4c8'],
    build: round((_th, t, n) => {
      const c = mixC('#d9781c', '#e48f26', 0.5 + n);
      c[3] = poleAO(t, 0.08);
      return t > 0.96 ? C('#6f6a2a', 0.8) : c;
    }, { na: 0.025, ns: 6 }),
  },
  mandarin: {
    rough: 0.5,
    tints: ['#ffffff', '#fff0dc'],
    build: round((_th, t, n) => {
      const c = mixC('#d8661a', '#e27a20', 0.5 + n);
      c[3] = poleAO(t, 0.12);
      return c;
    }, { y: dimpled(0.08, 0.05), bump: (th) => 1 + 0.02 * Math.cos(th * 9), na: 0.03 }),
  },
  lemon: {
    rough: 0.5,
    tints: ['#ffffff', '#f6f6e0', '#fff4d8'],
    build: round((_th, t, n) => {
      const c = mixC('#d9b836', '#e5c84a', 0.5 + n);
      if (t < 0.05 || t > 0.95) return mixC('#c6a832', '#8a8a2a', 0.4, 0.8);
      return c;
    }, { r: (t) => Math.pow(Math.sin(Math.PI * t), 0.75) * (t < 0.08 || t > 0.92 ? 0.55 : 1), na: 0.03, ns: 6 }),
  },
  pear: {
    rough: 0.5,
    tints: ['#ffffff', '#f4ecd0', '#e8ecd0'],
    build: round((_th, t, n) => {
      const c = mixC('#a9a43e', '#c3a344', 0.45 + n * 0.8);
      c[3] = poleAO(t, 0.1);
      return t > 0.95 ? C('#4a3a24', 0.7) : c;
    }, { r: (t) => (t < 0.55 ? Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.05)) : 0.55 + 0.45 * Math.cos((t - 0.55) * 3.2)) * (t > 0.97 ? 0.3 : 1), y: (t) => t }),
  },
  pomegranate: {
    rough: 0.45,
    tints: ['#ffffff', '#f0dcd4'],
    build: round((_th, t, n) => {
      if (t > 0.9) return C('#6a2a20', 0.6);
      const c = mixC('#7d2420', '#a8483a', 0.4 + n * 0.8);
      c[3] = poleAO(t, 0.12);
      return c;
    }, { r: (t) => (t > 0.86 ? 0.38 : Math.sin(Math.PI * Math.min(t, 0.86) / 0.95)), bump: (th) => 1 + 0.03 * Math.cos(th * 5), y: (t) => t }),
  },
  onion: {
    rough: 0.62,
    tints: ['#ffffff', '#f4e4d0', '#e8d4b8'],
    build: round((th, t, n) => {
      const stripe = 0.5 + 0.5 * Math.sin(th * 11 + n * 3);
      if (t > 0.9) return mixC('#7a5228', '#b4844a', stripe, 0.85);
      const c = mixC('#a46a32', '#c99a5a', stripe * 0.6 + n * 0.3);
      c[3] = poleAO(t, 0.1);
      return c;
    }, { r: (t) => Math.pow(Math.sin(Math.PI * t), t > 0.5 ? 1.6 : 0.8) * (t > 0.92 ? 0.35 : 1), y: (t) => t }),
  },
  garlic: {
    rough: 0.7,
    tints: ['#ffffff', '#f4f0ec'],
    build: round((th, t, n) => {
      const clove = 0.5 + 0.5 * Math.cos(th * 7);
      const c = mixC('#e7e0d2', '#b89aa8', (1 - t) * 0.4 * clove + n * 0.1);
      c[3] = 0.78 + 0.22 * clove;
      return c;
    }, { r: (t) => Math.pow(Math.sin(Math.PI * t), t > 0.5 ? 1.8 : 0.7) * (t > 0.92 ? 0.3 : 1), bump: (th) => 1 + 0.06 * Math.cos(th * 7), y: (t) => t }),
  },
  potato: {
    rough: 0.92,
    tints: ['#ffffff', '#f0e4d4', '#e4d4c0', '#f6ead8'],
    build: round((_th, t, n) => {
      const c = mixC('#a8875a', '#c4a676', 0.5 + n * 0.8);
      c[3] = 0.8 + 0.2 * clamp01(n * 2 + 0.5);
      return c;
    }, { na: 0.12, ns: 2.2 }),
  },
  beet: {
    rough: 0.72,
    tints: ['#ffffff', '#f0e0e0'],
    build: round((_th, t, n) => {
      if (t < 0.08) return C('#4a2a26', 0.7);
      const c = mixC('#4a1a24', '#6a2a30', 0.5 + n);
      c[3] = poleAO(t, 0.12);
      return c;
    }, { r: (t) => Math.sin(Math.PI * t) * (t < 0.15 ? 0.6 + t * 2.6 : 1), na: 0.08 }),
  },
  radish: {
    rough: 0.4,
    tints: ['#ffffff', '#f8e8ea'],
    build: round((_th, t, n) => (t < 0.3 ? mixC('#e8e0dc', '#b3283a', t / 0.3, poleAO(t, 0.1)) : mixC('#a82030', '#c03a44', 0.5 + n, t > 0.93 ? 0.8 : 1)), {
      r: (t) => Math.sin(Math.PI * t) * (t < 0.25 ? 0.4 + t * 2.4 : 1),
    }),
  },
  pepper: {
    rough: 0.22,
    tints: ['#ffffff', '#ffd8b0', '#d8f0a0', '#ffe080'],
    build: round((th, t, n) => {
      if (t > 0.94) return C('#4a6a2a', 0.7);
      const lobe = 0.5 + 0.5 * Math.cos(th * 4);
      const c = mixC('#a8261a', '#c43a22', lobe * 0.6 + n * 0.3);
      c[3] = 0.82 + 0.18 * lobe;
      return c;
    }, { r: (t) => Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.6) * (t > 0.9 ? 0.6 : 1), bump: (th) => 1 + 0.09 * Math.cos(th * 4), y: (t) => t }),
  },
  cabbage: {
    rough: 0.55,
    tints: ['#ffffff', '#eef4e0', '#e4ecd8'],
    build: (s, lod) => {
      const m = empty();
      blob(m, s, {
        ...RES(lod, [10, 16], [6, 9]),
        r: (t) => Math.sin(Math.PI * t),
        color: (th, t, n) => {
          const vein = Math.pow(Math.abs(Math.sin(th * 6 + t * 3 + n * 2)), 12);
          const c = mixC('#9fb873', '#c9d9a4', 0.4 + n * 0.6 + vein * 0.6);
          c[3] = 0.85 + 0.15 * vein;
          return c;
        },
        bump: (th, t) => 1 + 0.04 * Math.cos(th * 5 + t * 6),
        noiseAmp: 0.06,
      });
      return m;
    },
  },
  carrot: {
    rough: 0.66,
    lying: true,
    tints: ['#ffffff', '#ffe8d4', '#f4dcc4'],
    build: round((_th, t, n) => {
      if (t > 0.96) return C('#5a6a2a', 0.75);
      const ring = 0.5 + 0.5 * Math.sin(t * 90 + n * 4);
      return mixC('#c25a18', '#d8762a', 0.5 + n * 0.5, 0.86 + 0.14 * ring);
    }, { r: (t) => (t < 0.9 ? Math.pow(t / 0.9, 0.7) : 1 - (t - 0.9) * 4), y: (t) => t, hi: [10, 10] }),
  },
  cucumber: {
    rough: 0.45,
    lying: true,
    tints: ['#ffffff', '#e8f0d8', '#dce8cc'],
    build: round((th, t, n) => {
      const stripe = 0.5 + 0.5 * Math.cos(th * 6 + n);
      return mixC('#2c4a1c', '#5a7a34', stripe * 0.35 + n * 0.25 + (t < 0.2 ? 0.2 : 0), poleAO(t, 0.05));
    }, { r: (t) => Math.pow(Math.sin(Math.PI * t), 0.35), y: (t) => t, na: 0.06, ns: 6, hi: [12, 10] }),
  },
  eggplant: {
    rough: 0.24,
    lying: true,
    tints: ['#ffffff', '#f0e8f0'],
    build: round((_th, t, n) => {
      if (t > 0.86) return mixC('#3e5a2a', '#5a7a3a', n + 0.5, 0.8);
      return mixC('#24142a', '#3a2040', 0.5 + n * 0.5, poleAO(t, 0.06));
    }, { r: (t) => (t < 0.86 ? Math.pow(Math.sin(Math.PI * (t * 0.5 + 0.0)), 0.7) * (1 - t * 0.35) : 0.35 - (t - 0.86) * 1.2), y: (t) => t, hi: [12, 12] }),
  },
  banana: {
    rough: 0.5,
    tints: ['#ffffff', '#f4f0d0', '#e8ecc0'],
    build: (s, lod) => {
      const m = empty();
      const fingers = lod ? 4 : 5;
      const fw = s[0] / fingers;
      for (let f = 0; f < fingers; f++) {
        const x = -s[0] / 2 + fw * (f + 0.5);
        const len = s[2] * (0.9 + 0.1 * Math.sin(f * 2.1));
        const fm = empty();
        blob(
          fm,
          [s[1] * 0.42, len, s[1] * 0.42],
          {
            ...RES(lod, [8, 6], [4, 5]),
            r: (t) => Math.pow(Math.sin(Math.PI * t), 0.4) * (t > 0.92 ? 0.5 : 1),
            y: (t) => t,
            bump: (th) => 1 + 0.08 * Math.cos(th * 5),
            color: (_th, t, n) =>
              t < 0.06 ? C('#3a2a1a', 0.8) : t > 0.9 ? C('#6a7a3a', 0.85) : mixC('#d6b23c', '#c8b84a', 0.5 + n, 0.9 + 0.1 * Math.sin(_th * 5)),
            seed: f + 3,
          },
        );
        // lay the finger along Z, ends curving up, slightly fanned
        const fan = (f - (fingers - 1) / 2) * 0.12;
        for (let i = 0; i < fm.pos.length; i += 3) {
          const px = fm.pos[i]!;
          const py = fm.pos[i + 1]!;
          const pz = fm.pos[i + 2]!;
          const z = py - len / 2;
          const q = z / (len / 2);
          fm.pos[i] = x + px + z * fan;
          fm.pos[i + 1] = s[1] * 0.22 + pz + s[1] * 0.45 * q * q;
          fm.pos[i + 2] = z;
        }
        const b0 = m.pos.length / 3;
        m.pos.push(...fm.pos);
        m.col.push(...fm.col);
        m.idx.push(...fm.idx.map((k) => k + b0));
      }
      // crown stalk
      blob(m, [0.03, 0.04, 0.03], { rings: 3, segs: 5, r: () => 1, y: (t) => t, color: () => C('#5a4a2a', 0.8) }, [0, s[1] * 0.4, -s[2] / 2]);
      return m;
    },
  },
  grape: {
    rough: 0.32,
    tints: ['#ffffff', '#f0f4e0', '#e0e8c8'],
    build: (s, lod) => {
      const m = empty();
      if (lod) {
        blob(m, s, {
          rings: 6,
          segs: 8,
          r: (t) => Math.pow(t, 0.7) * Math.sin(Math.PI * (0.25 + t * 0.75)) * 1.1,
          y: (t) => t,
          bump: (th, t) => 1 + 0.12 * Math.cos(th * 4 + t * 9),
          color: (_th, _t, n) => mixC('#a8a64a', '#c4b860', 0.5 + n, 0.8),
        });
        return m;
      }
      const br = Math.min(s[0], s[2]) * 0.14;
      let k = 0;
      for (let ly = 0; ly < 7; ly++) {
        const t = ly / 6;
        const rad = (s[0] / 2 - br) * Math.sin(Math.PI * (0.18 + t * 0.62)) * (t > 0.6 ? 1 : 0.6 + t * 0.7);
        const n = Math.max(1, Math.round((rad * Math.PI * 2) / (br * 1.9)));
        for (let j = 0; j < n; j++) {
          const a = (j / n) * Math.PI * 2 + ly * 0.7;
          blob(
            m,
            [br * 2, br * 2.2, br * 2],
            { rings: 3, segs: 6, r: (q) => Math.sin(Math.PI * q), color: (_th, q) => mixC('#a8a64a', '#cbc06a', hash3(k, j, ly, 5), 0.75 + 0.25 * q), seed: k++ },
            [Math.cos(a) * rad, br * 0.2 + t * (s[1] - br * 2.4), Math.sin(a) * rad * (s[2] / s[0])],
          );
        }
      }
      return m;
    },
  },
  greens: {
    rough: 0.62,
    lying: true,
    tints: ['#ffffff', '#e8f0e0', '#dce8d0'],
    build: (s, lod) => {
      const m = empty();
      const blades = lod ? 0 : 9;
      // stems bundle + leafy top
      blob(m, [s[0] * 0.45, s[1] * 0.55, s[2] * 0.45], { rings: lod ? 3 : 5, segs: lod ? 5 : 7, r: () => 1, y: (t) => t, color: (_th, t) => mixC('#6a8a3a', '#4a6a2a', t, 0.85) });
      blob(
        m,
        [s[0], s[1] * 0.55, s[2]],
        {
          rings: lod ? 5 : 7,
          segs: lod ? 7 : 11,
          r: (t) => Math.sin(Math.PI * t) * (0.6 + t * 0.5),
          y: (t) => t,
          bump: (th, t) => 1 + 0.25 * Math.abs(Math.sin(th * 4 + t * 5)),
          color: (_th, _t, n) => mixC('#2e4a1e', '#4e7232', 0.5 + n, 0.7 + 0.3 * clamp01(n + 0.5)),
          noiseAmp: 0.2,
        },
        [0, s[1] * 0.45, 0],
      );
      for (let i = 0; i < blades; i++) {
        const a = (i / blades) * Math.PI * 2;
        blob(
          m,
          [s[0] * 0.3, s[1] * 0.3, s[0] * 0.08],
          { rings: 3, segs: 4, r: (t) => Math.sin(Math.PI * t), y: (t) => t, color: () => mixC('#3a5a24', '#5a823a', hash3(i, 1, 2, 3), 0.9), seed: i },
          [Math.cos(a) * s[0] * 0.38, s[1] * 0.62 + (i % 3) * 0.02, Math.sin(a) * s[2] * 0.38],
        );
      }
      return m;
    },
  },
};

/** Base colour of a shape for the crate mound under the top layer. */
export function moundColor(shape: string): V3 {
  const m = PRODUCE[shape]?.build([0.08, 0.08, 0.08], 1);
  if (!m || !m.col.length) return [0.2, 0.2, 0.2];
  let r = 0;
  let g = 0;
  let b = 0;
  const n = m.col.length / 4;
  for (let i = 0; i < m.col.length; i += 4) {
    r += m.col[i]!;
    g += m.col[i + 1]!;
    b += m.col[i + 2]!;
  }
  return [(r / n) * 0.55, (g / n) * 0.55, (b / n) * 0.55];
}

export const tintRGB = (h: string): V3 => srgb(h);
