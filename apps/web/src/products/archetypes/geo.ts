/**
 * Small procedural mesh kit for packaging archetypes (no three import: plain arrays, testable).
 * Every vertex carries a `region`: which material channel shades it (see REGION).
 * UVs of the LABEL region are in label space [0,1]^2 with v going DOWN (image rows): the label
 * atlas is uploaded with flipY = false, so uv (0,0) is the top-left pixel of the product's tile.
 */

export const REGION = {
  /** Printed label/print: sampled from the label atlas. */
  LABEL: 0,
  /** Body colour (per instance): HDPE bottle, tray, crust... */
  BODY: 1,
  /** Cap/lid/clip colour (per instance). */
  CAP: 2,
  /** Clear PET/glass shell: transparent material group. */
  CLEAR: 3,
  /** Bare aluminium/tinplate. */
  METAL: 4,
} as const;

export interface MeshData {
  pos: number[];
  nor: number[];
  uv: number[];
  region: number[];
  /** Triangles per material group: 0 = opaque, 1 = clear. */
  idx: [number[], number[]];
}

export const emptyMesh = (): MeshData => ({ pos: [], nor: [], uv: [], region: [], idx: [[], []] });

export function vert(
  m: MeshData,
  p: number[],
  n: number[],
  u: number,
  v: number,
  region: number,
): number {
  m.pos.push(p[0]!, p[1]!, p[2]!);
  const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
  m.nor.push(n[0]! / l, n[1]! / l, n[2]! / l);
  m.uv.push(u, v);
  m.region.push(region);
  return m.pos.length / 3 - 1;
}

export function tri(m: MeshData, a: number, b: number, c: number, group: 0 | 1 = 0): void {
  m.idx[group].push(a, b, c);
}

export const triCount = (m: MeshData): number => (m.idx[0].length + m.idx[1].length) / 3;

// ------------------------------------------------------------------------------------------------
// lathe

export interface ProfilePt {
  /** Radius (before the x/z ellipse scale). */
  r: number;
  y: number;
  region: number;
  /** Start a hard edge here (duplicates the ring with separate normals). */
  crease?: boolean;
}

export interface LatheOpts {
  segments: number;
  /** Ellipse scale of the cross-section. */
  sx?: number;
  sz?: number;
  /** Label band [y0, y1]: LABEL vertices map v = (y1 - y) / (y1 - y0) (top of band = v 0). */
  band?: [number, number];
  /** Planar label mapping (top view) for discs such as round bread: u = x / (2R) + .5, v = z / (2R) + .5. */
  planar?: number;
  /** Transparent shell group for CLEAR rings. */
  clearGroup?: boolean;
  /** Optional radial modulation, e.g. ribs: r * f(theta, y). */
  wobble?: (theta: number, y: number) => number;
}

/**
 * Surface of revolution around +Y; profile from bottom centre (r = 0) to top centre (r = 0).
 * Angle 0 faces +Z (the customer), so u = 0.5 is the label's front centre.
 */
export function lathe(m: MeshData, profile: ProfilePt[], o: LatheOpts): void {
  const sx = o.sx ?? 1;
  const sz = o.sz ?? 1;
  // expand creases into duplicated rings
  const rings: { p: ProfilePt; n: [number, number] }[] = [];
  const N = profile.length;
  const segNormal = (a: ProfilePt, b: ProfilePt): [number, number] => {
    const dr = b.r - a.r;
    const dy = b.y - a.y;
    const l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l]; // outward (r, y) normal of a profile going bottom -> top
  };
  for (let i = 0; i < N; i++) {
    const p = profile[i]!;
    const prev = profile[i - 1];
    const next = profile[i + 1];
    const nPrev = prev ? segNormal(prev, p) : null;
    const nNext = next ? segNormal(p, next) : null;
    if (p.crease && nPrev && nNext) {
      rings.push({ p, n: nPrev });
      rings.push({ p: { ...p, region: next ? next.region : p.region }, n: nNext });
    } else {
      const a = nPrev ?? nNext!;
      const b = nNext ?? nPrev!;
      rings.push({ p, n: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
    }
  }
  const S = o.segments;
  const base: number[] = [];
  for (const ring of rings) {
    base.push(m.pos.length / 3);
    for (let s = 0; s <= S; s++) {
      const u = s / S;
      const th = (u - 0.5) * Math.PI * 2; // u .5 -> theta 0 -> +Z
      const w = o.wobble ? o.wobble(th, ring.p.y) : 1;
      const r = ring.p.r * w;
      const x = Math.sin(th) * r * sx;
      const z = Math.cos(th) * r * sz;
      // normal of an ellipse-scaled surface: scale the radial part by 1/s
      const nx = (Math.sin(th) * ring.n[0]) / sx;
      const nz = (Math.cos(th) * ring.n[0]) / sz;
      let uu = u;
      let vv: number;
      if (o.planar) {
        uu = x / (2 * o.planar) + 0.5;
        vv = 0.5 + z / (2 * o.planar);
      } else if (o.band && ring.p.region === REGION.LABEL) {
        vv = (o.band[1] - ring.p.y) / (o.band[1] - o.band[0]);
      } else {
        vv = 0.5;
      }
      vert(m, [x, ring.p.y, z], [nx, ring.n[1], nz], uu, vv, ring.p.region);
    }
  }
  for (let k = 0; k < rings.length - 1; k++) {
    const a = rings[k]!;
    const b = rings[k + 1]!;
    if (a.p.y === b.p.y && a.p.r === b.p.r) continue; // crease duplicate
    const clear =
      o.clearGroup && (a.p.region === REGION.CLEAR || b.p.region === REGION.CLEAR) ? 1 : 0;
    for (let s = 0; s < S; s++) {
      const i0 = base[k]! + s;
      const i1 = base[k + 1]! + s;
      // outward winding: (tangent, up) is counter-clockwise seen from outside
      if (a.p.r < 1e-6) tri(m, i0, i1 + 1, i1, clear);
      else if (b.p.r < 1e-6) tri(m, i0, i0 + 1, i1, clear);
      else {
        tri(m, i0, i0 + 1, i1 + 1, clear);
        tri(m, i0, i1 + 1, i1, clear);
      }
    }
  }
}

/** Quarter-circle bevel points from (r0, y0) to (r1, y1) around corner (cr, cy). */
export function arc(
  cr: number,
  cy: number,
  rad: number,
  a0: number,
  a1: number,
  steps: number,
  region: number,
): ProfilePt[] {
  const out: ProfilePt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    out.push({ r: Math.max(0, cr + Math.cos(a) * rad), y: cy + Math.sin(a) * rad, region });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------
// rounded box with a label net

export type Face = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
/** Fractional rects [u0, v0, u1, v1] (v down) of each face in the label tile. */
export type Net = Record<Face, [number, number, number, number]>;

/**
 * Standard carton net for [w, h, d]: strip front | right | back | left of height h, top above and
 * bottom below the front panel. Total (2w + 2d) x (h + 2d).
 */
export function boxNet(w: number, h: number, d: number): Net {
  const W = 2 * w + 2 * d;
  const H = h + 2 * d;
  const r = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => [
    x0 / W,
    y0 / H,
    x1 / W,
    y1 / H,
  ];
  return {
    front: r(0, d, w, d + h),
    right: r(w, d, w + d, d + h),
    back: r(w + d, d, 2 * w + d, d + h),
    left: r(2 * w + d, d, W, d + h),
    top: r(0, 0, w, d),
    bottom: r(0, d + h, w, H),
  };
}

export interface RoundedBoxOpts {
  radius: number;
  /** Bevel segments (each rounded edge). */
  seg: number;
  /** Extra subdivisions of the flat part of each face (for deformers). */
  flatSeg?: number;
  net?: Net;
  region?: number;
  /** Per-vertex deformer applied to the final position (gets the face for context). */
  deform?: (p: number[], n: number[], face: Face) => void;
}

const FACE_AXES: Record<Face, { n: number[]; u: number[]; v: number[] }> = {
  // u: left->right as seen from outside, v: top->bottom (image rows)
  front: { n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0] },
  back: { n: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0] },
  right: { n: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0] },
  left: { n: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0] },
  top: { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  bottom: { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
};

/** Rounded box, bottom at y = 0, centred in x/z. */
export function roundedBox(m: MeshData, w: number, h: number, d: number, o: RoundedBoxOpts): void {
  const half = [w / 2, h / 2, d / 2];
  const rad = Math.min(o.radius, 0.49 * Math.min(w, h, d));
  const inner = half.map((v) => v - rad);
  const seg = Math.max(1, o.seg);
  const flat = Math.max(1, o.flatSeg ?? 1);
  // coordinates along one face axis in [-1, 1] of the half extent, dense at the rounded ends
  const axisCoords = (hv: number, iv: number): number[] => {
    const c: number[] = [];
    for (let i = 0; i <= seg; i++) c.push(-iv - rad * Math.sin(((seg - i) / seg) * (Math.PI / 2)));
    for (let i = 1; i < flat; i++) c.push(-iv + (2 * iv * i) / flat);
    for (let i = 0; i <= seg; i++) c.push(iv + rad * Math.sin((i / seg) * (Math.PI / 2)));
    void hv;
    return c;
  };
  const region = o.region ?? REGION.LABEL;
  for (const face of Object.keys(FACE_AXES) as Face[]) {
    const ax = FACE_AXES[face];
    const ia = ax.n.findIndex((c) => c !== 0);
    const iu = ax.u.findIndex((c) => c !== 0);
    const iv = ax.v.findIndex((c) => c !== 0);
    const cu = axisCoords(half[iu]!, inner[iu]!);
    const cv = axisCoords(half[iv]!, inner[iv]!);
    const rect = o.net?.[face] ?? [0, 0, 1, 1];
    const startIdx = m.pos.length / 3;
    for (let j = 0; j < cv.length; j++) {
      for (let i = 0; i < cu.length; i++) {
        const p = [0, 0, 0];
        p[ia] = ax.n[ia]! * half[ia]!;
        p[iu] = cu[i]! * ax.u[iu]!;
        p[iv] = cv[j]! * ax.v[iv]!;
        // push onto the rounded shell
        const c = p.map((v, k) => Math.max(-inner[k]!, Math.min(inner[k]!, v)));
        const dlt = p.map((v, k) => v - c[k]!);
        const dl = Math.hypot(dlt[0]!, dlt[1]!, dlt[2]!) || 1;
        const n = dlt.map((v) => v / dl);
        const q = c.map((v, k) => v + n[k]! * rad);
        q[1]! += h / 2;
        if (o.deform) o.deform(q, n, face);
        const fu = (cu[i]! + half[iu]!) / (2 * half[iu]!);
        const fv = (cv[j]! + half[iv]!) / (2 * half[iv]!);
        vert(
          m,
          q,
          n,
          rect[0] + (rect[2] - rect[0]) * fu,
          rect[1] + (rect[3] - rect[1]) * fv,
          region,
        );
      }
    }
    const cols = cu.length;
    for (let j = 0; j < cv.length - 1; j++)
      for (let i = 0; i < cols - 1; i++) {
        const a = startIdx + j * cols + i;
        const b = a + 1;
        const c = a + cols;
        const dd = c + 1;
        // u right, v down => (u x v) points into the box; wind clockwise in (u, v) to face out
        tri(m, a, c, b);
        tri(m, b, c, dd);
      }
  }
}

/** Recomputes smooth normals from the opaque+clear triangles (after deformation). */
export function recomputeNormals(m: MeshData, weldEps = 1e-5): void {
  const n = new Float64Array(m.pos.length);
  // weld by position so seams between faces shade smoothly
  const key = (i: number): string =>
    `${Math.round(m.pos[i * 3]! / weldEps)},${Math.round(m.pos[i * 3 + 1]! / weldEps)},${Math.round(m.pos[i * 3 + 2]! / weldEps)}`;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < m.pos.length / 3; i++) {
    const k = key(i);
    const g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  }
  for (const idx of m.idx)
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t]!, idx[t + 1]!, idx[t + 2]!];
      const p = (i: number): number[] => [m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!];
      const pa = p(a);
      const pb = p(b);
      const pc = p(c);
      const e1 = [pb[0]! - pa[0]!, pb[1]! - pa[1]!, pb[2]! - pa[2]!];
      const e2 = [pc[0]! - pa[0]!, pc[1]! - pa[1]!, pc[2]! - pa[2]!];
      const fn = [
        e1[1]! * e2[2]! - e1[2]! * e2[1]!,
        e1[2]! * e2[0]! - e1[0]! * e2[2]!,
        e1[0]! * e2[1]! - e1[1]! * e2[0]!,
      ];
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v * 3 + k]! += fn[k]!;
    }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const s = [0, 0, 0];
    for (const i of g) for (let k = 0; k < 3; k++) s[k]! += n[i * 3 + k]!;
    // only weld vertices whose normals are within ~60 degrees (keeps hard creases)
    for (const i of g) {
      const a = [n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!];
      const la = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
      const ls = Math.hypot(s[0]!, s[1]!, s[2]!) || 1;
      if ((a[0]! * s[0]! + a[1]! * s[1]! + a[2]! * s[2]!) / (la * ls) > 0.5)
        for (let k = 0; k < 3; k++) n[i * 3 + k] = s[k]!;
    }
  }
  for (let i = 0; i < m.pos.length / 3; i++) {
    const l = Math.hypot(n[i * 3]!, n[i * 3 + 1]!, n[i * 3 + 2]!) || 1;
    for (let k = 0; k < 3; k++) m.nor[i * 3 + k] = n[i * 3 + k]! / l;
  }
}

/** Appends `src` transformed by a translation and optional uniform scale. */
export function append(m: MeshData, src: MeshData, t: number[] = [0, 0, 0], s = 1): void {
  const off = m.pos.length / 3;
  for (let i = 0; i < src.pos.length; i += 3) {
    m.pos.push(src.pos[i]! * s + t[0]!, src.pos[i + 1]! * s + t[1]!, src.pos[i + 2]! * s + t[2]!);
  }
  m.nor.push(...src.nor);
  m.uv.push(...src.uv);
  m.region.push(...src.region);
  for (const g of [0, 1] as const) for (const i of src.idx[g]) m.idx[g].push(i + off);
}

export function bounds(m: MeshData): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, m.pos[i + k]!);
      max[k] = Math.max(max[k]!, m.pos[i + k]!);
    }
  return { min, max };
}
