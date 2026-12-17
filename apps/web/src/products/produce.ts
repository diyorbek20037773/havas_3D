/**
 * Loose produce (CLAUDE.md §8, §2 rules 2, 7, 8): procedural fruit/vegetable meshes with vertex colour
 * (+ cavity AO in alpha), irregular silhouettes from seeded noise and per-type anatomy (apple stem in
 * its cavity, tomato calyx, pepper/pear stems, cabbage outer leaves, root tails, banana hands).
 * One mesh per shape and LOD; per-instance tint, size, rotation and a vertex warp in the material
 * (`skin.warp`) make every unit unique, so piles never look cloned. Skin micro detail (citrus pores,
 * apple lenticels, potato eyes, banana sugar spots) is procedural in the material from `skin`.
 * Mesh space: Y up, bottom at y=0, centred on X/Z, built at the catalog size.
 */
import type { V3 } from './archetypes';

/** 0 near (anatomy, ~250-400 tris), 1 mid (~80), 2 far piles (~36). */
export type ProduceLod = 0 | 1 | 2;

export interface ProduceMesh {
  pos: number[];
  col: number[];
  idx: number[];
  /** Optional explicit normals (one per vertex); computed from the faces when absent. */
  nor?: number[];
}

/** Per-type skin parameters for the produce material (see materials.ts produceMaterial). */
export interface ProduceSkin {
  /** Micro-normal strength (pores, wrinkles). */
  bump: number;
  /** Micro detail frequency, cycles per metre in mesh space. */
  freq: number;
  /** Per-instance low-frequency shape warp along the normal, metres. */
  warp: number;
  /** Spots: > 0 light lenticels, < 0 dark spots (potato eyes, banana sugar spots). */
  speck: number;
  /** Low-frequency albedo mottling (0..0.3). */
  mottle: number;
}

export interface ProduceShape {
  build(size: V3, lod: ProduceLod): ProduceMesh;
  /** Perceptual roughness of the skin. */
  rough: number;
  skin: ProduceSkin;
  /** Lies on its side in piles (long vegetables). */
  lying?: boolean;
  /** Pile spacing as a fraction of the footprint (< 1: pieces nest into each other, e.g. banana hands). */
  nest?: number;
  /** Per-instance tint palette (sRGB multipliers around 1). */
  tints: string[];
  /** Photoscanned type whose skin structure this procedural type borrows (produce_scans atlas tile). */
  skinScan?: string;
  /** Extra random tilt (radians, full range) of pieces in a crate pile: round produce tumbles in a real
   * crate, so the stems / necks do not all stand up in rows. */
  tumble?: number;
}

// ------------------------------------------------------------------------------------------------
// helpers

const toLin = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
const srgb = (h: string): V3 => {
  const s = h.replace('#', '');
  const f = (i: number): number => toLin(parseInt(s.slice(i, i + 2), 16) / 255);
  return [f(0), f(2), f(4)];
};
/** Real-world albedo: skins are less chromatic than their "named" colour (rule 2). */
const SAT = 0.84;
const natural = (c: V3): V3 => {
  const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return [y + (c[0] - y) * SAT, y + (c[1] - y) * SAT, y + (c[2] - y) * SAT];
};
const lerp3 = (a: V3, b: V3, t: number): V3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const sm = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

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

type RGBA = [number, number, number, number];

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
  color(th: number, t: number, n: number): RGBA;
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
  const push = (x: number, y: number, z: number, c: RGBA): void => {
    out.pos.push(x + offset[0], y + offset[1], z + offset[2]);
    out.col.push(...c);
  };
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
  // winding: counter-clockwise seen from outside (front faces out; the material is single-sided)
  for (let j = 0; j < S; j++) out.idx.push(base, ring(1, j), ring(1, j + 1));
  for (let i = 1; i < b.rings - 1; i++)
    for (let j = 0; j < S; j++) {
      const a = ring(i, j);
      const bb = ring(i, j + 1);
      const c = ring(i + 1, j);
      const d = ring(i + 1, j + 1);
      out.idx.push(a, d, bb, a, c, d);
    }
  for (let j = 0; j < S; j++) out.idx.push(top, ring(b.rings - 1, j + 1), ring(b.rings - 1, j));
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Tube along a polyline (stems, root tails), open at the start (buried), capped at the end. */
function tube(
  out: ProduceMesh,
  pts: V3[],
  radii: number[],
  segs: number,
  col: (k: number) => RGBA,
): void {
  const base = out.pos.length / 3;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const d = norm(sub(pts[Math.min(n - 1, i + 1)]!, pts[Math.max(0, i - (i === n - 1 ? 1 : 0))]!));
    const a: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(d, a));
    const v = cross(d, u);
    for (let j = 0; j < segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      const r = radii[i]!;
      const p = pts[i]!;
      out.pos.push(
        p[0] + (u[0] * Math.cos(th) + v[0] * Math.sin(th)) * r,
        p[1] + (u[1] * Math.cos(th) + v[1] * Math.sin(th)) * r,
        p[2] + (u[2] * Math.cos(th) + v[2] * Math.sin(th)) * r,
      );
      out.col.push(...col(i / (n - 1)));
    }
  }
  const last = pts[n - 1]!;
  const dl = norm(sub(last, pts[n - 2]!));
  out.pos.push(
    last[0] + dl[0] * radii[n - 1]! * 0.4,
    last[1] + dl[1] * radii[n - 1]! * 0.4,
    last[2] + dl[2] * radii[n - 1]! * 0.4,
  );
  out.col.push(...col(1));
  const tip = out.pos.length / 3 - 1;
  const at = (i: number, j: number): number => base + i * segs + (j % segs);
  // winding: outward normals (ring j runs u -> v = d x u around the axis d)
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < segs; j++)
      out.idx.push(
        at(i, j),
        at(i + 1, j + 1),
        at(i + 1, j),
        at(i, j),
        at(i, j + 1),
        at(i + 1, j + 1),
      );
  for (let j = 0; j < segs; j++) out.idx.push(at(n - 1, j), at(n - 1, j + 1), tip);
}

/**
 * Thin two-sided sheet (leaves, sepals): grid over (u, v) in [0,1]^2. The front side faces away from
 * `centre`; the back side is offset by `thick` and wound the other way, so it reads solid from both sides.
 */
function sheet(
  out: ProduceMesh,
  nu: number,
  nv: number,
  P: (u: number, v: number) => V3,
  col: (u: number, v: number, back: boolean) => RGBA,
  centre: V3,
  thick: number,
): void {
  const e = 1e-3;
  const p0 = P(0.5, 0.5);
  const nrm = norm(
    cross(sub(P(0.5 + e, 0.5), P(0.5 - e, 0.5)), sub(P(0.5, 0.5 + e), P(0.5, 0.5 - e))),
  );
  const flip = dot(nrm, sub(p0, centre)) < 0;
  for (const back of [false, true]) {
    const base = out.pos.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        let p = P(u, v);
        if (back) {
          const uu = Math.min(1 - e, Math.max(e, u));
          const vv = Math.min(1 - e, Math.max(e, v));
          let n = norm(cross(sub(P(uu + e, vv), P(uu - e, vv)), sub(P(uu, vv + e), P(uu, vv - e))));
          if (flip) n = [-n[0], -n[1], -n[2]];
          p = [p[0] - n[0] * thick, p[1] - n[1] * thick, p[2] - n[2] * thick];
        }
        out.pos.push(...p);
        out.col.push(...col(u, v, back));
      }
    const at = (i: number, j: number): number => base + j * (nu + 1) + i;
    const ccw = flip !== back; // front: cross(Pu, Pv) outward unless flipped
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = at(i, j);
        const b = at(i + 1, j);
        const c = at(i, j + 1);
        const d = at(i + 1, j + 1);
        if (!ccw) out.idx.push(a, b, d, a, d, c);
        else out.idx.push(a, d, b, a, c, d);
      }
  }
}

const empty = (): ProduceMesh => ({ pos: [], col: [], idx: [] });
const RES = (
  lod: ProduceLod,
  hi: [number, number],
  lo: [number, number],
): { rings: number; segs: number } =>
  lod === 2
    ? { rings: Math.max(4, lo[0] - 2), segs: Math.max(6, lo[1] - 3) }
    : lod
      ? { rings: lo[0], segs: lo[1] }
      : { rings: hi[0], segs: hi[1] };
const HI: [number, number] = [10, 14];
const LO: [number, number] = [6, 8];

/** Sphere heights with stem/blossom-end cavities pulled in at the poles. */
const dimpled =
  (dTop: number, dBot: number) =>
  (t: number): number => {
    const y = (1 - Math.cos(Math.PI * t)) / 2;
    return y - dTop * sm((t - 0.8) / 0.2) + dBot * sm((0.2 - t) / 0.2);
  };

function round(
  colorFn: BlobSpec['color'],
  o: {
    r?: (t: number) => number;
    y?: (t: number) => number;
    bump?: BlobSpec['bump'];
    na?: number;
    ns?: number;
    hi?: [number, number];
    lo?: [number, number];
  } = {},
) {
  return (s: V3, lod: ProduceLod): ProduceMesh => {
    const m = empty();
    blob(m, s, {
      ...RES(lod, o.hi ?? HI, o.lo ?? LO),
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

/** Adds parts (stems, calyx, leaves) to a body built by `round`, on LOD0 only (or both with `always`). */
const withParts =
  (
    body: (s: V3, lod: ProduceLod) => ProduceMesh,
    parts: (m: ProduceMesh, s: V3, lod: ProduceLod) => void,
    always = false,
  ) =>
  (s: V3, lod: ProduceLod): ProduceMesh => {
    const m = body(s, lod);
    if (!lod || always) parts(m, s, lod);
    return m;
  };

const C = (h: string, a = 1): RGBA => [...natural(srgb(h)), a];
const mixC = (a: string, b: string, t: number, ao = 1): RGBA => [
  ...natural(lerp3(srgb(a), srgb(b), clamp01(t))),
  ao,
];
/** Cavity darkening near the poles. */
const poleAO = (t: number, k = 0.1): number => 0.72 + 0.28 * clamp01(Math.min(t, 1 - t) / k);

/** Stem standing in the top cavity at height `y0` (fraction of H), leaning and slightly curved. */
function stem(
  m: ProduceMesh,
  s: V3,
  y0: number,
  len: number,
  r: number,
  hex: string,
  lean = 0.25,
): void {
  const H = s[1];
  const pts: V3[] = [
    [0, H * y0 - r, 0],
    [len * lean * 0.3, H * y0 + len * 0.45, 0],
    [len * lean, H * y0 + len * 0.95, len * 0.08],
  ];
  tube(m, pts, [r * 1.25, r, r * 0.85], 5, (k) => mixC(hex, '#3a2a18', k * 0.6, 0.85));
}

/** Star of `n` sepals on top of a round fruit (tomato, eggplant, pomegranate crown). */
function calyx(
  m: ProduceMesh,
  s: V3,
  o: {
    n: number;
    reach: number;
    width: number;
    top: number;
    droop: number;
    hex: string;
    hex2: string;
  },
): void {
  const [W, H, D] = s;
  const centre: V3 = [0, H * 0.4, 0];
  for (let k = 0; k < o.n; k++) {
    const a0 = (k / o.n) * Math.PI * 2 + hash3(k, 3, 1, 9) * 0.4;
    const reach = o.reach * (0.85 + 0.3 * hash3(k, 7, 2, 9));
    sheet(
      m,
      2,
      4,
      (u, v) => {
        const phi = 0.04 + v * reach; // polar angle from the top
        const half = o.width * Math.pow(1 - v, 0.8) * (0.25 + 0.75 * sm(v * 4));
        const az = a0 + (u - 0.5) * 2 * half;
        const lift = 1.02 + 0.06 * v * v * (1 - o.droop) - 0.02 * o.droop * v;
        const x = Math.sin(phi) * Math.cos(az) * (W / 2) * lift;
        const z = Math.sin(phi) * Math.sin(az) * (D / 2) * lift;
        // on the (lifted) sphere, pulled down into the stem cavity near the centre
        const y =
          H / 2 + Math.cos(phi) * (H / 2) * lift - H * (1 - o.top) * (1 - sm(v * 1.6)) + 0.0015;
        return [x, y, z];
      },
      (_u, v, back) => mixC(o.hex, o.hex2, v * 0.6 + (back ? 0.2 : 0), back ? 0.7 : 0.9),
      centre,
      0.0007,
    );
  }
}

// ------------------------------------------------------------------------------------------------
// shapes

export const PRODUCE: Record<string, ProduceShape> = {
  apple: {
    tumble: 0.9,
    rough: 0.3,
    skin: { bump: 0.3, freq: 700, warp: 0.0016, speck: 0.55, mottle: 0.16 },
    tints: ['#ffffff', '#f2e4dc', '#ffe9d0', '#e8d4d0', '#f6eadc'],
    build: withParts(
      round(
        (th, t, n) => {
          const blush = clamp01(0.5 + 0.5 * Math.sin(th + 0.8) + n * 0.7 + (t - 0.5) * 0.3);
          const streak = 0.5 + 0.5 * Math.sin(th * 23 + n * 6);
          const c = mixC('#b5a44e', '#8e2a22', blush * (0.72 + 0.28 * streak));
          if (t > 0.9) return mixC('#6a5a30', '#8e2a22', 0.35, 0.62);
          c[3] = poleAO(t, 0.16);
          return c;
        },
        {
          r: (t) => Math.pow(Math.sin(Math.PI * t), 0.85) * (0.93 + 0.09 * t),
          y: dimpled(0.16, 0.07),
          bump: (th, t) => 1 + 0.03 * Math.cos(th * 5) * sm((0.4 - t) / 0.4),
          na: 0.035,
          ns: 2.5,
        },
      ),
      (m, s) => stem(m, s, 0.84, s[1] * 0.26, 0.0019, '#5a4426'),
    ),
  },
  tomato: {
    tumble: 0.8,
    rough: 0.17,
    skin: { bump: 0.06, freq: 400, warp: 0.0012, speck: 0, mottle: 0.12 },
    tints: ['#ffffff', '#ffe8de', '#f4dcd4', '#fff0e0'],
    build: withParts(
      round(
        (_th, t, n) => {
          if (t > 0.94) return C('#5a6a2e', 0.65);
          const c = mixC('#a8301e', '#bd4a24', 0.4 + n * 0.5 + (t > 0.75 ? (t - 0.75) * 1.2 : 0));
          c[3] = poleAO(t, 0.14);
          return c;
        },
        {
          y: dimpled(0.08, 0.02),
          bump: (th, t) =>
            1 + 0.04 * Math.cos(th * 5 + 0.3) * Math.sin(Math.PI * t) * (0.6 + 0.4 * t),
          na: 0.03,
        },
      ),
      (m, s) => {
        calyx(m, s, {
          n: 5,
          reach: 0.62,
          width: 0.22,
          top: 0.94,
          droop: 0.6,
          hex: '#4e6a2a',
          hex2: '#6e8a3a',
        });
        stem(m, s, 0.94, s[1] * 0.12, 0.0022, '#4e6a2a', 0.15);
      },
    ),
  },
  orange: {
    tumble: 0.9,
    rough: 0.36,
    skin: { bump: 0.55, freq: 900, warp: 0.0012, speck: 0.08, mottle: 0.08 },
    tints: ['#ffffff', '#fff0dc', '#ffe4c8', '#f8ecd8'],
    build: round(
      (_th, t, n) => {
        // stem scar / navel: the pole fans span ~30 % of the radius, so only a hint of colour and no
        // cavity (a pit + pole AO read as a black "bullet hole" on the fruit lying sideways in the crate)
        if (t > 0.975) return C('#b8822c', 0.96);
        if (t < 0.03) return C('#c67620', 0.97);
        const c = mixC('#d06a12', '#dc801a', 0.5 + n);
        c[3] = 0.92 + 0.08 * poleAO(t, 0.06);
        return c;
      },
      { na: 0.025, ns: 6 },
    ),
  },
  mandarin: {
    tumble: 0.9,
    rough: 0.36,
    skin: { bump: 0.5, freq: 850, warp: 0.0014, speck: 0.06, mottle: 0.1 },
    tints: ['#ffffff', '#fff0dc', '#ffe6cc'],
    build: round(
      (_th, t, n) => {
        if (t > 0.97) return C('#b8782a', 0.96);
        const c = mixC('#d05a12', '#da6e18', 0.5 + n);
        c[3] = 0.92 + 0.08 * poleAO(t, 0.1);
        return c;
      },
      { y: dimpled(0.025, 0.012), bump: (th) => 1 + 0.02 * Math.cos(th * 9), na: 0.035 },
    ),
  },
  lemon: {
    tumble: 1.0,
    rough: 0.36,
    skin: { bump: 0.55, freq: 850, warp: 0.0012, speck: 0.05, mottle: 0.1 },
    tints: ['#ffffff', '#f6f6e0', '#fff4d8'],
    build: round(
      (_th, t, n) => {
        // lemon is one of the few really saturated produce colours (AgX and natural() mute it further)
        const c = mixC('#d2a810', '#dcb81c', 0.5 + n);
        if (t < 0.05 || t > 0.95) return mixC('#c4a018', '#8a8a2a', 0.3, 0.92);
        return c;
      },
      {
        r: (t) => Math.pow(Math.sin(Math.PI * t), 0.75) * (t < 0.08 || t > 0.92 ? 0.55 : 1),
        na: 0.03,
        ns: 6,
      },
    ),
  },
  pear: {
    rough: 0.44,
    skin: { bump: 0.15, freq: 500, warp: 0.0018, speck: -0.3, mottle: 0.18 },
    tints: ['#ffffff', '#f4ecd0', '#e8ecd0'],
    build: withParts(
      round(
        (_th, t, n) => {
          const c = mixC('#a19c40', '#b89a44', 0.45 + n * 0.8 + t * 0.2);
          c[3] = poleAO(t, 0.1);
          return t > 0.95 ? C('#4a3a24', 0.7) : c;
        },
        {
          r: (t) =>
            (t < 0.55
              ? Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.05))
              : 0.55 + 0.45 * Math.cos((t - 0.55) * 3.2)) * (t > 0.97 ? 0.3 : 1),
          y: (t) => t,
        },
      ),
      (m, s) => stem(m, s, 0.98, s[1] * 0.2, 0.0018, '#5a4426', 0.4),
    ),
  },
  pomegranate: {
    tumble: 0.9,
    rough: 0.45,
    skin: { bump: 0.12, freq: 220, warp: 0.002, speck: 0, mottle: 0.2 },
    tints: ['#ffffff', '#f0dcd4', '#f4e0d0'],
    build: round(
      (_th, t, n) => {
        if (t > 0.9) return C('#6a2a20', 0.6);
        const c = mixC('#74251f', '#9e4a36', 0.4 + n * 0.8);
        c[3] = poleAO(t, 0.12);
        return c;
      },
      {
        r: (t) =>
          t > 0.86
            ? 0.38 * (1 + 0.25 * sm((t - 0.9) / 0.1))
            : Math.sin((Math.PI * Math.min(t, 0.86)) / 0.95),
        bump: (th, t) =>
          1 + 0.03 * Math.cos(th * 5) + (t > 0.9 ? 0.2 * Math.max(0, Math.cos(th * 6)) : 0),
        y: (t) => t,
      },
    ),
  },
  onion: {
    tumble: 1.5,
    rough: 0.55,
    skin: { bump: 0.18, freq: 260, warp: 0.0028, speck: 0, mottle: 0.14 },
    tints: ['#ffffff', '#f4e4d0', '#e8d4b8', '#f0dcc0'],
    build: withParts(
      round(
        (th, t, n) => {
          const stripe = 0.5 + 0.5 * Math.sin(th * 11 + n * 3);
          if (t > 0.9) return mixC('#6e4a24', '#a67a44', stripe, 0.8);
          const c = mixC('#9a6430', '#b98e54', stripe * 0.6 + n * 0.3);
          c[3] = poleAO(t, 0.1);
          return c;
        },
        {
          r: (t) => Math.pow(Math.sin(Math.PI * t), t > 0.5 ? 1.6 : 0.8) * (t > 0.92 ? 0.35 : 1),
          y: (t) => t,
          na: 0.06,
          ns: 2.4,
        },
      ),
      (m, s) => {
        // dry root tuft at the base
        tube(
          m,
          [
            [0, s[1] * 0.04, 0],
            [0.002, -0.002, 0.001],
          ],
          [s[0] * 0.08, s[0] * 0.05],
          5,
          () => C('#7a6040', 0.7),
        );
      },
    ),
  },
  garlic: {
    tumble: 1.3,
    rough: 0.66,
    skin: { bump: 0.12, freq: 300, warp: 0.0012, speck: 0, mottle: 0.1 },
    tints: ['#ffffff', '#f4f0ec', '#f0e8e4'],
    build: round(
      (th, t, n) => {
        const clove = 0.5 + 0.5 * Math.cos(th * 7);
        const c = mixC('#ddd6c8', '#ad92a0', (1 - t) * 0.4 * clove + n * 0.1);
        c[3] = 0.74 + 0.26 * clove;
        return c;
      },
      {
        r: (t) => Math.pow(Math.sin(Math.PI * t), t > 0.5 ? 1.8 : 0.7) * (t > 0.92 ? 0.3 : 1),
        bump: (th) => 1 + 0.07 * Math.cos(th * 7),
        y: (t) => t,
      },
    ),
  },
  potato: {
    tumble: 0.6,
    rough: 0.9,
    skin: { bump: 0.5, freq: 240, warp: 0.0045, speck: -0.6, mottle: 0.24 },
    tints: ['#ffffff', '#f0e4d4', '#e4d4c0', '#f6ead8', '#ead8c0'],
    build: round(
      (_th, _t, n) => {
        const c = mixC('#9c7e54', '#b89a6c', 0.5 + n * 0.8);
        c[3] = 0.78 + 0.22 * clamp01(n * 2 + 0.5);
        return c;
      },
      { na: 0.16, ns: 1.8, r: (t) => Math.pow(Math.sin(Math.PI * t), 0.8) },
    ),
  },
  beet: {
    tumble: 1.3,
    rough: 0.72,
    skin: { bump: 0.3, freq: 260, warp: 0.003, speck: -0.15, mottle: 0.18 },
    tints: ['#ffffff', '#f0e0e0', '#e8d8d8'],
    build: withParts(
      round(
        (_th, t, n) => {
          if (t > 0.92) return C('#4a2a26', 0.7);
          const c = mixC('#441a22', '#62282e', 0.5 + n);
          c[3] = poleAO(t, 0.12);
          return c;
        },
        { r: (t) => Math.sin(Math.PI * t) * (t < 0.15 ? 0.6 + t * 2.6 : 1), na: 0.08 },
      ),
      (m, s) => {
        tube(
          m,
          [
            [0, s[1] * 0.06, 0],
            [0.003, -s[1] * 0.12, 0.002],
            [0.008, -s[1] * 0.3, 0.004],
          ],
          [s[0] * 0.07, s[0] * 0.03, s[0] * 0.008],
          4,
          () => C('#5a2a28', 0.8),
        );
        tube(
          m,
          [
            [0, s[1] * 0.95, 0],
            [0.002, s[1] * 1.04, 0],
          ],
          [s[0] * 0.1, s[0] * 0.08],
          6,
          () => C('#5a3a30', 0.75),
        );
      },
    ),
  },
  radish: {
    tumble: 1.4,
    rough: 0.4,
    skin: { bump: 0.08, freq: 300, warp: 0.0015, speck: 0.1, mottle: 0.1 },
    tints: ['#ffffff', '#f8e8ea'],
    build: withParts(
      round(
        (_th, t, n) =>
          t < 0.16
            ? mixC('#d8cfc8', '#9a2232', sm(t / 0.16), 0.9)
            : mixC('#93202e', '#ab3442', 0.5 + n, t > 0.93 ? 0.8 : 1),
        {
          r: (t) => Math.sin(Math.PI * t) * (t < 0.25 ? 0.4 + t * 2.4 : 1),
        },
      ),
      (m, s) =>
        tube(
          m,
          [
            [0, s[1] * 0.03, 0],
            [0.002, -s[1] * 0.2, 0.001],
            [0.006, -s[1] * 0.45, 0.003],
          ],
          [s[0] * 0.05, s[0] * 0.02, s[0] * 0.006],
          4,
          () => C('#d8cfc4', 0.85),
        ),
    ),
  },
  pepper: {
    skinScan: 'tomato',
    rough: 0.14,
    skin: { bump: 0.05, freq: 150, warp: 0.0022, speck: 0, mottle: 0.06 },
    tints: ['#ffffff', '#ffd8b0', '#d8f0a0', '#ffe080', '#ffe8d8'],
    build: withParts(
      round(
        (th, t, n) => {
          if (t > 0.94) return C('#4a6a2a', 0.7);
          const lobe = 0.5 + 0.5 * Math.cos(th * 4);
          const c = mixC('#9e261a', '#b63a22', lobe * 0.6 + n * 0.3);
          c[3] = 0.8 + 0.2 * lobe;
          return c;
        },
        {
          r: (t) =>
            Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.6) * (t > 0.9 ? 0.6 : 1),
          bump: (th) => 1 + 0.09 * Math.cos(th * 4),
          y: (t) => t,
        },
      ),
      (m, s) => {
        const H = s[1];
        tube(
          m,
          [
            [0, H * 0.9, 0],
            [0, H * 1.0, 0],
            [0.004, H * 1.08, 0.002],
            [0.009, H * 1.13, 0.003],
          ],
          [0.007, 0.0055, 0.0045, 0.004],
          6,
          (k) => mixC('#4e6a2a', '#7a8a4a', k, 0.85),
        );
      },
    ),
  },
  cabbage: {
    skinScan: 'onion',
    rough: 0.5,
    skin: { bump: 0.3, freq: 110, warp: 0.004, speck: 0, mottle: 0.16 },
    tints: ['#ffffff', '#eef4e0', '#e4ecd8', '#f4f4e4'],
    build: (s, lod) => {
      const m = empty();
      blob(m, [s[0] * 0.94, s[1] * 0.96, s[2] * 0.94], {
        ...RES(lod, [12, 18], [8, 12]),
        r: (t) => Math.sin(Math.PI * t),
        color: (th, t, n) => {
          const vein = Math.pow(Math.abs(Math.sin(th * 6 + t * 3 + n * 2)), 12);
          const c = mixC('#a9bb80', '#c8d4a2', 0.4 + n * 0.6 + vein * 0.6);
          c[3] = 0.85 + 0.15 * vein;
          return c;
        },
        bump: (th, t) => 1 + 0.035 * Math.cos(th * 5 + t * 6),
        noiseAmp: 0.05,
      });
      // wrapper leaves in two rings: inner ones hug the head, the outer ring is looser and its wavy
      // edges peel away from the head (the layered silhouette of a real head, not a smooth ball)
      const inner = lod === 2 ? 3 : lod ? 4 : 5;
      const leaves = inner + (lod === 2 ? 0 : lod ? 2 : 3);
      const [W, H, D] = s;
      for (let k = 0; k < leaves; k++) {
        const outer = k >= inner;
        const kk = outer ? k - inner : k;
        const nk = outer ? leaves - inner : inner;
        const a0 = (kk / nk) * Math.PI * 2 + hash3(k, 1, 1, 5) * 0.6 + (outer ? 0.9 : 0);
        const span = (outer ? 1.9 : 1.5) + 0.5 * hash3(k, 2, 1, 5);
        const top = (outer ? 0.42 : 0.55) + 0.2 * hash3(k, 3, 1, 5);
        const peel = outer ? 0.2 + 0.1 * hash3(k, 4, 1, 5) : 0.07;
        sheet(
          m,
          lod === 2 ? 4 : lod ? 7 : outer ? 8 : 9,
          lod === 2 ? 3 : 4,
          (u, v) => {
            const th = a0 + (u - 0.5) * span;
            const edge = top + 0.06 * Math.sin(u * Math.PI * 5 + k);
            const t = 0.06 + v * edge;
            const flare =
              (outer ? 1.03 : 1.0) +
              peel * Math.pow(v, 2.5) * (0.6 + 0.4 * Math.sin(u * 9 + k)) +
              0.035 * Math.sin(u * Math.PI);
            const r = Math.sin(Math.PI * t) * flare;
            return [
              Math.cos(th) * r * (W / 2),
              ((1 - Math.cos(Math.PI * t)) / 2) * H,
              Math.sin(th) * r * (D / 2),
            ];
          },
          (u, v, back) => {
            const vein = Math.pow(Math.abs(Math.cos((u - 0.5) * 3.1)), 40);
            // outer leaves are darker and greener; the edges dry to a paler, slightly brown rim
            const rim = sm((v - 0.82) / 0.18) * (outer ? 0.6 : 0.3);
            const c = outer
              ? mixC(
                  '#5f7a3e',
                  '#9cb278',
                  v * 0.4 + vein * 0.5 + (back ? 0.3 : 0),
                  back ? 0.7 : 0.92,
                )
              : mixC(
                  '#7f9858',
                  '#b7c88e',
                  v * 0.5 + vein * 0.5 + (back ? 0.25 : 0),
                  back ? 0.75 : 0.95,
                );
            const dry = C('#b4ae7c', c[3]!);
            return [
              c[0] + (dry[0] - c[0]) * rim,
              c[1] + (dry[1] - c[1]) * rim,
              c[2] + (dry[2] - c[2]) * rim,
              c[3]!,
            ];
          },
          [0, H * 0.5, 0],
          0.0012,
        );
      }
      return m;
    },
  },
  carrot: {
    skinScan: 'potato',
    rough: 0.62,
    skin: { bump: 0.35, freq: 420, warp: 0.0012, speck: -0.18, mottle: 0.1 },
    lying: true,
    tints: ['#ffffff', '#ffe8d4', '#f4dcc4'],
    build: withParts(
      round(
        (_th, t, n) => {
          if (t > 0.96) return C('#5a6a2a', 0.75);
          const ring = 0.5 + 0.5 * Math.sin(t * 90 + n * 4);
          return mixC('#b8561a', '#cc6e28', 0.5 + n * 0.5, 0.86 + 0.14 * ring);
        },
        {
          r: (t) => (t < 0.9 ? Math.pow(t / 0.9, 0.7) : 1 - (t - 0.9) * 4),
          y: (t) => t,
          hi: [12, 10],
        },
      ),
      (m, s) =>
        tube(
          m,
          [
            [0, s[1] * 0.99, 0],
            [0, s[1] * 1.03, 0],
          ],
          [s[0] * 0.18, s[0] * 0.15],
          5,
          () => C('#55702e', 0.8),
        ),
    ),
  },
  cucumber: {
    skinScan: 'orange',
    rough: 0.36,
    skin: { bump: 0.5, freq: 260, warp: 0.0018, speck: 0.22, mottle: 0.16 },
    lying: true,
    tints: ['#ffffff', '#e8f0d8', '#dce8cc'],
    build: round(
      (th, t, n) => {
        const stripe = 0.5 + 0.5 * Math.cos(th * 6 + n);
        return mixC(
          '#2c4a1e',
          '#58763a',
          stripe * 0.35 + n * 0.25 + (t < 0.2 ? 0.2 : 0),
          poleAO(t, 0.05),
        );
      },
      {
        r: (t) => Math.pow(Math.sin(Math.PI * t), 0.35),
        y: (t) => t,
        na: 0.06,
        ns: 6,
        hi: [14, 10],
      },
    ),
  },
  eggplant: {
    skinScan: 'tomato',
    rough: 0.17,
    skin: { bump: 0.04, freq: 200, warp: 0.002, speck: 0, mottle: 0.1 },
    lying: true,
    tints: ['#ffffff', '#f0e8f0', '#e8e0e8'],
    build: withParts(
      round(
        (_th, t, n) => {
          if (t > 0.86) return mixC('#3e5a2a', '#5a7a3a', n + 0.5, 0.8);
          return mixC('#26162a', '#3a2240', 0.5 + n * 0.5, poleAO(t, 0.06));
        },
        {
          r: (t) =>
            t < 0.86
              ? Math.pow(Math.sin(Math.PI * (t * 0.5)), 0.7) * (1 - t * 0.35)
              : 0.35 - (t - 0.86) * 1.2,
          y: (t) => t,
          hi: [13, 12],
        },
      ),
      (m, s) =>
        tube(
          m,
          [
            [0, s[1] * 0.96, 0],
            [0, s[1] * 1.04, 0],
            [0.003, s[1] * 1.1, 0.002],
          ],
          [s[0] * 0.12, s[0] * 0.09, s[0] * 0.08],
          5,
          (k) => mixC('#4a6430', '#6a7a40', k, 0.8),
        ),
    ),
  },
  banana: {
    rough: 0.45,
    nest: 0.78,
    skin: { bump: 0.06, freq: 180, warp: 0, speck: -0.3, mottle: 0.12 },
    tints: ['#ffffff', '#fff4d0', '#eef0b8', '#fff0c8'],
    build: (s, lod) => {
      const m = empty();
      const fingers = lod ? 4 : 5;
      const fw = s[0] / fingers;
      for (let f = 0; f < fingers; f++) {
        const x = -s[0] / 2 + fw * (f + 0.5);
        const len = s[2] * (0.9 + 0.1 * Math.sin(f * 2.1));
        const fm = empty();
        blob(fm, [s[1] * 0.42, len, s[1] * 0.42], {
          ...RES(lod, [10, 6], [5, 5]),
          // ridged finger, narrowing at the stalk end into a pedicel that runs into the crown
          r: (t) =>
            Math.pow(Math.sin(Math.PI * Math.min(t, 0.9)), 0.4) *
            (1 - 0.62 * sm((t - 0.78) / 0.14)) *
            (t > 0.97 ? Math.sqrt(Math.max(0, (1 - t) / 0.03)) : 1),
          y: (t) => t,
          bump: (th) => 1 + 0.11 * Math.cos(th * 5),
          // blossom end: a dry black nub with a bruised brown ring; pedicel: green going brown at the crown;
          // ridges a touch greener (they ripen last)
          color: (th, t, n) => {
            const ridge = Math.pow(Math.abs(Math.cos(th * 2.5)), 8);
            if (t < 0.045) return C('#1e1610', 0.75);
            if (t < 0.13) return mixC('#4a3418', '#b08a1c', sm((t - 0.045) / 0.085), 0.85);
            if (t > 0.8) return mixC('#9a9a3a', '#5e5226', sm((t - 0.8) / 0.2), 0.85);
            const body = mixC('#e0a804', '#d6b414', 0.5 + n, 0.9 + 0.1 * Math.sin(th * 5));
            const g = mixC('#b8b030', '#d0aa18', 1 - ridge * 0.5);
            return [
              body[0] * (1 - ridge * 0.2) + g[0] * ridge * 0.2,
              body[1] * (1 - ridge * 0.2) + g[1] * ridge * 0.2,
              body[2] * (1 - ridge * 0.2) + g[2] * ridge * 0.2,
              body[3]!,
            ];
          },
          seed: f + 3,
        });
        // lay the finger along Z, ends curving up, slightly fanned; stalk ends meet at the crown
        const fan = (f - (fingers - 1) / 2) * 0.12;
        for (let i = 0; i < fm.pos.length; i += 3) {
          const px = fm.pos[i]!;
          const py = fm.pos[i + 1]!;
          const pz = fm.pos[i + 2]!;
          const z = py - len / 2;
          const q = z / (len / 2);
          const toCrown = sm((q - 0.55) / 0.45);
          fm.pos[i] = (x + z * fan) * (1 - toCrown * 0.55) + px;
          // (x, y, z) -> (x, -z, y): a rotation, so the outward winding survives (a plain y/z swap mirrors)
          fm.pos[i + 1] = s[1] * 0.22 - pz + s[1] * 0.45 * q * q;
          fm.pos[i + 2] = z;
        }
        const b0 = m.pos.length / 3;
        m.pos.push(...fm.pos);
        m.col.push(...fm.col);
        m.idx.push(...fm.idx.map((k) => k + b0));
      }
      // crown stalk: a short, thick, cut stem rising from where the fingers meet
      const cr = s[1] * 0.11;
      tube(
        m,
        [
          [0, s[1] * 0.5, s[2] * 0.4],
          [0, s[1] * 0.68, s[2] * 0.5],
          [0, s[1] * 0.8, s[2] * 0.56],
        ],
        [cr * 1.15, cr, cr * 0.92],
        lod ? 5 : 7,
        (k) => mixC('#7a7238', '#5a4626', k, 0.85),
      );
      return m;
    },
  },
  grape: {
    lying: true,
    rough: 0.26,
    skin: { bump: 0, freq: 100, warp: 0, speck: 0.1, mottle: 0.06 },
    tints: ['#ffffff', '#f0f4e0', '#e0e8c8'],
    build: (s, lod) => {
      const m = empty();
      if (lod > 1) {
        blob(m, s, {
          rings: 6,
          segs: 8,
          r: (t) => Math.pow(t, 0.7) * Math.sin(Math.PI * (0.25 + t * 0.75)) * 1.1,
          y: (t) => t,
          bump: (th, t) => 1 + 0.12 * Math.cos(th * 4 + t * 9),
          color: () => mixC('#8a9e38', '#9aaa44', 0.5, 0.8),
        });
        return m;
      }
      // LOD0: ~60 berries; LOD1: ~30 larger, lower-poly berries -- still reads as a bunch of grapes at 1-2 m
      // (a single smooth blob read as a pale lozenge in the produce1m view)
      const layers = 5;
      const br = Math.min(s[0], s[2]) * (lod ? 0.18 : 0.17);
      const segs = 7;
      const rings = lod ? 3 : 4;
      const nor: number[] = [];
      m.nor = nor;
      let k = 0;
      for (let ly = 0; ly < layers; ly++) {
        const t = ly / (layers - 1);
        const rad =
          (s[0] / 2 - br) * Math.sin(Math.PI * (0.18 + t * 0.62)) * (t > 0.6 ? 1 : 0.6 + t * 0.7);
        const n = Math.max(1, Math.round((rad * Math.PI * 2) / (br * 1.9)));
        for (let j = 0; j < n; j++) {
          const a = (j / n) * Math.PI * 2 + ly * 0.7;
          const v0 = m.pos.length;
          const o: V3 = [
            Math.cos(a) * rad,
            br * 0.2 + t * (s[1] - br * 2.4),
            Math.sin(a) * rad * (s[2] / s[0]),
          ];
          blob(
            m,
            [br * 2, br * 2.2, br * 2],
            {
              rings,
              segs,
              r: (q) => Math.sin(Math.PI * q),
              color: (_th, q) => mixC('#8a9e38', '#a6b444', hash3(k, j, ly, 5), 0.75 + 0.25 * q),
              seed: k++,
            },
            o,
          );
          // ellipsoid normals: a 20-40 triangle berry then shades as a smooth sphere (faceted
          // face normals read as a honeycomb)
          for (let v = v0; v < m.pos.length; v += 3) {
            const nx = (m.pos[v]! - o[0]) / br;
            const ny = (m.pos[v + 1]! - o[1] - br * 1.1) / (br * 1.1);
            const nz = (m.pos[v + 2]! - o[2]) / br;
            const l = Math.hypot(nx, ny, nz) || 1;
            nor.push(nx / l, ny / l, nz / l);
          }
        }
      }
      return m;
    },
  },
  greens: {
    rough: 0.6,
    nest: 0.9,
    skin: { bump: 0.2, freq: 160, warp: 0.003, speck: 0, mottle: 0.22 },
    lying: true,
    tints: ['#ffffff', '#e8f0e0', '#dce8d0'],
    build: (s, lod) => {
      // a tied bunch: thin parallel stems, then clumpy, irregular leaf masses spread along the top half
      // (one smooth leafy blob read as a green lozenge)
      const m = empty();
      const nst = lod > 1 ? 1 : lod ? 4 : 7;
      for (let i = 0; i < nst; i++) {
        const a = i * 2.39996;
        const off = nst > 1 ? s[0] * 0.13 * Math.sqrt((i + 0.5) / nst) : 0;
        blob(
          m,
          [
            nst > 1 ? s[0] * 0.1 : s[0] * 0.4,
            s[1] * (0.55 + 0.06 * hash3(i, 4, 1, 9)),
            nst > 1 ? s[0] * 0.1 : s[2] * 0.4,
          ],
          {
            rings: lod ? 2 : 3,
            segs: nst > 1 ? 4 : 5,
            r: () => 1,
            y: (t) => t,
            color: (_th, t) => mixC('#7c9c4c', '#587a34', t, 0.85),
            seed: i,
          },
          [Math.cos(a) * off, 0, Math.sin(a) * off * (s[2] / s[0])],
        );
      }
      const nl = lod > 1 ? 3 : lod ? 5 : 9;
      for (let i = 0; i < nl; i++) {
        const t = nl > 1 ? i / (nl - 1) : 0.5;
        const h = hash3(i, 7, 3, 1);
        const a = i * 2.39996 + 0.6;
        const rr = s[0] * 0.24 * (0.4 + 0.6 * h);
        blob(
          m,
          [s[0] * (0.5 + 0.3 * h), s[1] * (0.18 + 0.08 * h), s[2] * (0.5 + 0.3 * h)],
          {
            rings: lod ? 3 : 4,
            segs: lod ? 5 : 7,
            r: (q) => Math.sin(Math.PI * q),
            bump: (th, q) => 1 + 0.32 * Math.abs(Math.sin(th * 5 + q * 7 + i)),
            color: (_th, _q, n) =>
              mixC('#2a481a', '#4c7232', 0.5 + n, 0.62 + 0.38 * clamp01(n + 0.5)),
            noiseAmp: 0.35,
            noiseScale: 5,
            seed: i + 11,
          },
          [Math.cos(a) * rr, s[1] * (0.36 + 0.42 * t), Math.sin(a) * rr * (s[2] / s[0])],
        );
      }
      return m;
    },
  },
};

/** Base colour of a shape (mean vertex colour x cavity), for the pile underneath the top layers. */
export function moundColor(shape: string): V3 {
  const m = PRODUCE[shape]?.build([0.08, 0.08, 0.08], 1);
  if (!m || !m.col.length) return [0.2, 0.2, 0.2];
  let r = 0;
  let g = 0;
  let b = 0;
  const n = m.col.length / 4;
  for (let i = 0; i < m.col.length; i += 4) {
    r += m.col[i]! * m.col[i + 3]!;
    g += m.col[i + 1]! * m.col[i + 3]!;
    b += m.col[i + 2]! * m.col[i + 3]!;
  }
  return [r / n, g / n, b / n];
}

export const tintRGB = (h: string): V3 => srgb(h);
