/**
 * Packaging archetypes (CLAUDE.md §8): real dimensions, bevelled, region-tagged meshes.
 * Each archetype is built once at a reference size (median of its catalog products); instances
 * scale it to their own size. Origin = bottom centre, front (+Z) faces the customer.
 */
import {
  REGION,
  append,
  arc,
  boxNet,
  emptyMesh,
  lathe,
  recomputeNormals,
  roundedBox,
  tri,
  vert,
  type Face,
  type MeshData,
  type Net,
  type ProfilePt,
} from './geo';

export type V3 = [number, number, number];
export type LOD = 0 | 1;

/** Where the label tile's faces are, in fractional tile coordinates (v down). */
export interface LabelLayout {
  /** Physical size of the whole tile in metres (sets the pixel budget). */
  w: number;
  h: number;
  faces: Partial<Net>;
  kind: 'box' | 'wrap' | 'planar' | 'pillow';
}

export interface RegionMat {
  rough: number;
  metal: number;
}

export interface ArchetypeMaterial {
  label: RegionMat;
  body: RegionMat;
  cap: RegionMat;
  metal: RegionMat;
  /** Transparent shell (PET/glass): base opacity and roughness. */
  clear?: { opacity: number; rough: number };
  /** Brushed-metal anisotropy for cans. */
  anisotropy?: number;
  /** Strength of the film crinkle / paper grain normal noise. */
  grain?: number;
}

export interface Archetype {
  id: string;
  build(size: V3, lod: LOD): MeshData;
  label(size: V3): LabelLayout;
  /** Front silhouette for the far impostor: polygon in [-w/2, w/2] x [0, h]. */
  silhouette(size: V3): [number, number][];
  mat: ArchetypeMaterial;
}

const M = (rough: number, metal = 0): RegionMat => ({ rough, metal });
const DEF_MAT: ArchetypeMaterial = { label: M(0.5), body: M(0.45), cap: M(0.4), metal: M(0.3, 1) };
const rectSil = (s: V3): [number, number][] => [
  [-s[0] / 2, 0],
  [s[0] / 2, 0],
  [s[0] / 2, s[1]],
  [-s[0] / 2, s[1]],
];
const latheSil = (prof: ProfilePt[], sx = 1): [number, number][] => {
  const right = prof.map((p) => [p.r * sx, p.y] as [number, number]);
  const left = [...right].reverse().map(([x, y]) => [-x, y] as [number, number]);
  return [...right, ...left];
};

// ------------------------------------------------------------------------------------------------
// box family

function plainBox(m: MeshData, w: number, h: number, d: number, net: Net, region: number): void {
  roundedBox(m, w, h, d, { radius: 0.0005, seg: 1, net, region });
}

function netBox(
  id: string,
  radius: number,
  seg: number,
  mat: ArchetypeMaterial,
  extra?: (m: MeshData, s: V3, lod: LOD) => void,
): Archetype {
  return {
    id,
    mat,
    build(s, lod) {
      const m = emptyMesh();
      const net = boxNet(s[0], s[1], s[2]);
      if (lod === 1) plainBox(m, s[0], s[1], s[2], net, REGION.LABEL);
      else roundedBox(m, s[0], s[1], s[2], { radius, seg, net });
      extra?.(m, s, lod);
      return m;
    },
    label: (s) => ({
      w: 2 * s[0] + 2 * s[2],
      h: s[1] + 2 * s[2],
      faces: boxNet(s[0], s[1], s[2]),
      kind: 'box',
    }),
    silhouette: rectSil,
  };
}

/** Screw cap / spout on top of a brick carton (front-left like Tetra caps). */
function cap(
  m: MeshData,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  lod: LOD,
  region: number = REGION.CAP,
): void {
  const prof: ProfilePt[] = [
    { r: 0, y: 0, region },
    { r, y: 0, region, crease: true },
    ...arc(r - 0.0015, h - 0.0015, 0.0015, 0, Math.PI / 2, lod ? 1 : 2, region),
    { r: 0, y: h, region },
  ];
  const c = emptyMesh();
  lathe(c, prof, { segments: lod ? 6 : 14 });
  append(m, c, [x, y, z]);
}

// ------------------------------------------------------------------------------------------------
// lathe family

interface LatheSpec {
  id: string;
  profile(s: V3, lod: LOD): ProfilePt[];
  band(s: V3): [number, number];
  mat: ArchetypeMaterial;
  sz?: number;
  segments?: [number, number];
  clear?: boolean;
  wobble?: (th: number, y: number, s: V3) => number;
}

function latheArch(spec: LatheSpec): Archetype {
  return {
    id: spec.id,
    mat: spec.mat,
    build(s, lod) {
      const m = emptyMesh();
      const [s0, s1] = spec.segments ?? [22, 8];
      lathe(m, spec.profile(s, lod), {
        segments: lod ? s1 : s0,
        sz: spec.sz,
        band: spec.band(s),
        clearGroup: spec.clear,
        wobble: spec.wobble ? (th, y) => spec.wobble!(th, y, s) : undefined,
      });
      return m;
    },
    label(s) {
      const [y0, y1] = spec.band(s);
      const sz = spec.sz ?? 1;
      const a = s[0] / 2;
      const b = (s[0] / 2) * sz;
      // ellipse perimeter (Ramanujan)
      const per = Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
      return {
        w: per,
        h: y1 - y0,
        faces: { front: [0.3, 0, 0.7, 1], back: [0.8, 0, 1, 1], left: [0, 0, 0.2, 1] },
        kind: 'wrap',
      };
    },
    silhouette: (s) => latheSil(spec.profile(s, 1)),
  };
}

const L = REGION.LABEL;
const B = REGION.BODY;
const C = REGION.CAP;
const T = REGION.CLEAR;
const MT = REGION.METAL;

/** PET bottle (water, soda): clear shell + label band + cap. */
const bottlePet = latheArch({
  id: 'bottle_pet',
  clear: true,
  segments: [20, 8],
  mat: {
    label: M(0.28),
    body: M(0.3),
    cap: M(0.38),
    metal: M(0.3, 1),
    clear: { opacity: 0.18, rough: 0.04 },
  },
  band: (s) => [s[1] * 0.34, s[1] * 0.58],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    const st = lod ? 1 : 2;
    return [
      { r: 0, y: 0.008, region: T },
      { r: R * 0.55, y: 0, region: T },
      ...arc(R - 0.006, 0.008, 0.006, -Math.PI / 2, 0, st, T),
      { r: R, y: H * 0.12, region: T },
      ...(lod
        ? []
        : [
            { r: R * 0.95, y: H * 0.16, region: T },
            { r: R, y: H * 0.2, region: T },
          ]),
      { r: R, y: H * 0.34, region: T, crease: true },
      { r: R * 1.004, y: H * 0.34, region: L },
      { r: R * 1.004, y: H * 0.58, region: L, crease: true },
      { r: R, y: H * 0.58, region: T },
      { r: R, y: H * 0.62, region: T },
      ...(lod ? [] : [{ r: R * 0.9, y: H * 0.71, region: T }]),
      { r: R * 0.68, y: H * 0.79, region: T },
      { r: R * 0.42, y: H * 0.87, region: T },
      { r: 0.0135, y: H * 0.9, region: T, crease: true },
      { r: 0.017, y: H * 0.9, region: C },
      { r: 0.017, y: H * 0.905, region: C, crease: true },
      { r: 0.0145, y: H * 0.912, region: C },
      { r: 0.0152, y: H * 0.912, region: C, crease: true },
      { r: 0.0152, y: H - 0.002, region: C },
      { r: 0.0135, y: H, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Glass bottle (mineral water, lemonade, vinegar): tinted glass + label + crown/screw cap. */
const bottleGlass = latheArch({
  id: 'bottle_glass',
  clear: true,
  segments: [20, 8],
  mat: {
    label: M(0.42),
    body: M(0.1),
    cap: M(0.32, 0.9),
    metal: M(0.25, 1),
    clear: { opacity: 0.42, rough: 0.03 },
  },
  band: (s) => [s[1] * 0.18, s[1] * 0.5],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    return [
      { r: 0, y: 0.004, region: T },
      { r: R * 0.8, y: 0, region: T },
      ...arc(R - 0.004, 0.004, 0.004, -Math.PI / 2, 0, lod ? 1 : 2, T),
      { r: R, y: H * 0.18, region: T, crease: true },
      { r: R * 1.003, y: H * 0.18, region: L },
      { r: R * 1.003, y: H * 0.5, region: L, crease: true },
      { r: R, y: H * 0.5, region: T },
      { r: R, y: H * 0.56, region: T },
      ...(lod ? [] : [{ r: R * 0.82, y: H * 0.66, region: T }]),
      { r: R * 0.48, y: H * 0.76, region: T },
      { r: 0.0125, y: H * 0.9, region: T, crease: true },
      { r: 0.0145, y: H * 0.9, region: C },
      { r: 0.0145, y: H - 0.002, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Opaque HDPE bottle (kefir, ayran, bleach): body colour + shrink sleeve + cap. */
const bottleHdpe = latheArch({
  id: 'bottle_hdpe',
  segments: [20, 8],
  mat: { label: M(0.3), body: M(0.42), cap: M(0.4), metal: M(0.3, 1), grain: 0.2 },
  band: (s) => [s[1] * 0.05, s[1] * 0.74],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    return [
      { r: 0, y: 0.003, region: B },
      { r: R * 0.8, y: 0, region: B },
      ...arc(R - 0.006, 0.006, 0.006, -Math.PI / 2, 0, lod ? 1 : 2, B),
      { r: R, y: H * 0.05, region: B, crease: true },
      { r: R * 1.003, y: H * 0.05, region: L },
      { r: R * 1.003, y: H * 0.74, region: L },
      { r: R * 0.82, y: H * 0.8, region: L, crease: true },
      { r: R * 0.8, y: H * 0.81, region: B },
      ...(lod ? [] : [{ r: R * 0.62, y: H * 0.86, region: B }]),
      { r: R * 0.42, y: H * 0.89, region: B, crease: true },
      { r: R * 0.46, y: H * 0.89, region: C },
      { r: R * 0.46, y: H - 0.003, region: C },
      { r: R * 0.42, y: H, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Oil bottle: tinted PET with a grip waist, elliptic section. */
const oilBottle = latheArch({
  id: 'oil_bottle',
  clear: true,
  sz: 0.78,
  segments: [20, 8],
  mat: {
    label: M(0.3),
    body: M(0.3),
    cap: M(0.38),
    metal: M(0.3, 1),
    clear: { opacity: 0.55, rough: 0.05 },
  },
  band: (s) => [s[1] * 0.3, s[1] * 0.56],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    return [
      { r: 0, y: 0.006, region: T },
      { r: R * 0.7, y: 0, region: T },
      ...arc(R - 0.006, 0.006, 0.006, -Math.PI / 2, 0, lod ? 1 : 2, T),
      { r: R, y: H * 0.16, region: T },
      { r: R * 0.92, y: H * 0.24, region: T },
      { r: R * 0.95, y: H * 0.3, region: T, crease: true },
      { r: R * 0.955, y: H * 0.3, region: L },
      { r: R * 0.98, y: H * 0.56, region: L, crease: true },
      { r: R * 0.975, y: H * 0.56, region: T },
      { r: R, y: H * 0.66, region: T },
      { r: R * 0.62, y: H * 0.8, region: T },
      { r: 0.016, y: H * 0.89, region: T, crease: true },
      { r: 0.0195, y: H * 0.89, region: C },
      { r: 0.0195, y: H - 0.003, region: C },
      { r: 0.017, y: H, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Beverage / food can: aluminium ends, printed body, brushed anisotropic metal. */
const can = latheArch({
  id: 'can',
  segments: [24, 8],
  mat: {
    label: M(0.24, 0.65),
    body: M(0.3, 1),
    cap: M(0.3, 1),
    metal: M(0.22, 1),
    anisotropy: 0.6,
  },
  band: (s) => [s[1] * 0.06, s[1] * 0.9],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    const neck = H > 1.4 * s[0] ? 0.82 : 0.95;
    return [
      { r: 0, y: 0.006, region: MT },
      { r: R * 0.72, y: 0.004, region: MT },
      { r: R * 0.82, y: 0, region: MT },
      ...(lod ? [] : [{ r: R * 0.96, y: H * 0.03, region: MT }]),
      { r: R, y: H * 0.06, region: MT, crease: true },
      { r: R, y: H * 0.06, region: L },
      { r: R, y: H * 0.9, region: L, crease: true },
      { r: R * (neck + 0.08), y: H * 0.95, region: MT },
      { r: R * neck, y: H * 0.985, region: MT },
      { r: R * (neck + 0.02), y: H, region: MT, crease: true },
      { r: R * (neck - 0.06), y: H * 0.99, region: MT },
      { r: 0, y: H * 0.99, region: MT },
    ];
  },
});

/** Glass jar (paste, honey, coffee, pickles): opaque content colour behind glossy glass, label, lid. */
const jar = latheArch({
  id: 'jar',
  segments: [22, 8],
  mat: { label: M(0.38), body: M(0.06), cap: M(0.3, 0.85), metal: M(0.3, 1) },
  band: (s) => [s[1] * 0.16, s[1] * 0.66],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    return [
      { r: 0, y: 0.003, region: B },
      { r: R * 0.85, y: 0, region: B },
      ...arc(R - 0.006, 0.006, 0.006, -Math.PI / 2, 0, lod ? 1 : 2, B),
      { r: R, y: H * 0.16, region: B, crease: true },
      { r: R * 1.002, y: H * 0.16, region: L },
      { r: R * 1.002, y: H * 0.66, region: L, crease: true },
      { r: R, y: H * 0.66, region: B },
      { r: R, y: H * 0.76, region: B },
      { r: R * 0.88, y: H * 0.84, region: B, crease: true },
      { r: R * 0.9, y: H * 0.84, region: C },
      { r: R * 0.9, y: H - 0.003, region: C },
      { r: R * 0.87, y: H, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Yogurt / smetana tub: tapered printed wall, rim, foil or printed lid (CAP). */
const tub = latheArch({
  id: 'tub',
  segments: [22, 8],
  mat: { label: M(0.32), body: M(0.4), cap: M(0.28, 0.6), metal: M(0.3, 1), grain: 0.15 },
  band: (s) => [0.004, s[1] * 0.9],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    return [
      { r: 0, y: 0.002, region: B },
      { r: R * 0.8, y: 0, region: B, crease: true },
      { r: R * 0.81, y: 0.004, region: L },
      ...(lod ? [] : [{ r: R * 0.905, y: H * 0.5, region: L }]),
      { r: R * 0.985, y: H * 0.9, region: L, crease: true },
      { r: R * 1.03, y: H * 0.92, region: C },
      { r: R * 1.03, y: H * 0.97, region: C, crease: true },
      { r: R * 1.0, y: H, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Oval HDPE bottle with flip cap (dish soap, shampoo, ketchup). */
const flatBottle = latheArch({
  id: 'flat_bottle',
  sz: 0.6,
  segments: [20, 8],
  mat: { label: M(0.3), body: M(0.35), cap: M(0.38), metal: M(0.3, 1), grain: 0.12 },
  band: (s) => [s[1] * 0.12, s[1] * 0.68],
  profile(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    return [
      { r: 0, y: 0.003, region: B },
      { r: R * 0.85, y: 0, region: B },
      ...arc(R - 0.008, 0.008, 0.008, -Math.PI / 2, 0, lod ? 1 : 2, B),
      { r: R, y: H * 0.12, region: B, crease: true },
      { r: R * 1.004, y: H * 0.12, region: L },
      { r: R * 1.004, y: H * 0.68, region: L, crease: true },
      { r: R, y: H * 0.68, region: B },
      { r: R * 0.92, y: H * 0.76, region: B },
      ...(lod ? [] : [{ r: R * 0.65, y: H * 0.82, region: B }]),
      { r: R * 0.42, y: H * 0.84, region: B, crease: true },
      { r: R * 0.5, y: H * 0.84, region: C },
      { r: R * 0.5, y: H * 0.96, region: C },
      { r: R * 0.3, y: H, region: C },
      { r: 0, y: H, region: C },
    ];
  },
});

/** Sausage chub lying along X: printed casing band, casing colour, metal clips. */
const chub: Archetype = {
  id: 'chub',
  mat: { label: M(0.3), body: M(0.32), cap: M(0.3, 1), metal: M(0.3, 1), grain: 0.1 },
  build(s, lod) {
    const Lh = s[0]; // length along X
    const R = s[1] / 2;
    const prof: ProfilePt[] = [
      { r: 0, y: 0, region: MT },
      { r: R * 0.22, y: 0.0, region: MT },
      { r: R * 0.22, y: 0.012, region: MT, crease: true },
      { r: R * 0.25, y: 0.014, region: B },
      ...arc(R * 0.78, 0.014 + R * 0.95, R * 0.22, -Math.PI / 2, 0, lod ? 1 : 3, B).map((p) => ({
        ...p,
        r: Math.max(p.r, R * 0.3),
      })),
      { r: R, y: Lh * 0.3, region: B, crease: true },
      { r: R * 1.003, y: Lh * 0.3, region: L },
      { r: R * 1.003, y: Lh * 0.7, region: L, crease: true },
      { r: R, y: Lh * 0.7, region: B },
      ...arc(R * 0.78, Lh - 0.014 - R * 0.95, R * 0.22, 0, Math.PI / 2, lod ? 1 : 3, B).map(
        (p) => ({ ...p, r: Math.max(p.r, R * 0.3) }),
      ),
      { r: R * 0.25, y: Lh - 0.014, region: B, crease: true },
      { r: R * 0.22, y: Lh - 0.012, region: MT },
      { r: R * 0.22, y: Lh, region: MT },
      { r: 0, y: Lh, region: MT },
    ];
    const m = emptyMesh();
    lathe(m, prof, { segments: lod ? 8 : 18, band: [Lh * 0.3, Lh * 0.7] });
    // lie down: lathe axis Y -> X, centred, resting on y = 0
    for (let i = 0; i < m.pos.length; i += 3) {
      const x = m.pos[i]!;
      const y = m.pos[i + 1]!;
      const z = m.pos[i + 2]!;
      m.pos[i] = y - Lh / 2;
      m.pos[i + 1] = -x + R;
      m.pos[i + 2] = z;
      const nx = m.nor[i]!;
      m.nor[i] = m.nor[i + 1]!;
      m.nor[i + 1] = -nx;
    }
    // label tile: u along the length (left -> right as seen from the front), v around (top -> down)
    for (let i = 0; i < m.uv.length; i += 2) {
      const u = m.uv[i]!;
      m.uv[i] = 1 - m.uv[i + 1]!;
      m.uv[i + 1] = u;
    }
    return m;
  },
  label: (s) => ({
    w: s[0] * 0.4,
    h: Math.PI * s[1],
    faces: { front: [0, 0.25, 1, 0.75] },
    kind: 'box',
  }),
  silhouette: (s) => {
    const r = s[1] / 2;
    const out: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const a = -Math.PI / 2 + (i / 8) * Math.PI;
      out.push([s[0] / 2 - r + Math.cos(a) * r, r + Math.sin(a) * r]);
    }
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI / 2 + (i / 8) * Math.PI;
      out.push([-s[0] / 2 + r + Math.cos(a) * r, r + Math.sin(a) * r]);
    }
    return out;
  },
};

/** Round flat bread (patir / obi non): thick rim, stamped thin centre; crust drawn in the atlas (planar). */
const roundBread: Archetype = {
  id: 'round_bread',
  mat: { label: M(0.78), body: M(0.8), cap: M(0.8), metal: M(0.3, 1), grain: 0.35 },
  build(s, lod) {
    const R = s[0] / 2;
    const H = s[1];
    const m = emptyMesh();
    const prof: ProfilePt[] = [
      { r: 0, y: 0.004, region: L },
      { r: R * 0.9, y: 0, region: L },
      ...arc(R - H * 0.5, H * 0.5, H * 0.5, -Math.PI / 2, Math.PI / 2, lod ? 3 : 7, L),
      { r: R * 0.72, y: H * 0.82, region: L },
      { r: R * 0.6, y: H * 0.42, region: L },
      ...(lod ? [] : [{ r: R * 0.3, y: H * 0.36, region: L }]),
      { r: 0, y: H * 0.4, region: L },
    ];
    lathe(m, prof, {
      segments: lod ? 10 : 28,
      planar: R,
      wobble: (th) => 1 + 0.012 * Math.sin(th * 3 + 1) + 0.008 * Math.sin(th * 7),
    });
    return m;
  },
  label: (s) => ({ w: s[0], h: s[2], faces: { top: [0, 0, 1, 1] }, kind: 'planar' }),
  silhouette: (s) => [
    [-s[0] / 2, 0.004],
    [-s[0] / 2 + 0.01, 0],
    [s[0] / 2 - 0.01, 0],
    [s[0] / 2, 0.004],
    [s[0] / 2, s[1] * 0.7],
    [s[0] / 2 - 0.03, s[1]],
    [-s[0] / 2 + 0.03, s[1]],
    [-s[0] / 2, s[1] * 0.7],
  ],
};

// ------------------------------------------------------------------------------------------------
// soft packs

/**
 * Pillow pack (chips, pasta bag, frozen food, sachets): front and back film sheets meeting at the
 * side edges, crimped seals top and bottom. Label tile: front | back halves.
 */
function pillowMesh(s: V3, lod: LOD, sealFrac: number, puff: number): MeshData {
  const [w, h, d] = s;
  const nu = lod ? 4 : 12;
  const nv = lod ? 4 : 14;
  const m = emptyMesh();
  const seal = Math.min(0.03, h * sealFrac);
  for (const side of [1, -1]) {
    const base = m.pos.length / 3;
    for (let j = 0; j <= nv; j++) {
      const fv = j / nv; // 0 top, 1 bottom
      const y = h - fv * h;
      const inSeal = y > h - seal || y < seal;
      const ey = inSeal
        ? 0
        : Math.sin(
            Math.PI * Math.min(1, Math.max(0, Math.min(y - seal, h - seal - y) / (h * 0.25)) * 0.5),
          );
      for (let i = 0; i <= nu; i++) {
        const fu = i / nu;
        const xn = fu * 2 - 1;
        const x = xn * (w / 2) * (inSeal ? 1 : 1 - 0.04 * ey);
        const ex = Math.pow(Math.max(0, 1 - xn * xn), 0.5);
        let z = (d / 2) * ex * ey * (1 + puff * 0.1);
        if (inSeal) z = 0.0008 + (lod ? 0 : 0.0006 * Math.sin(x * 900));
        const u = side > 0 ? fu * 0.5 : 0.5 + (1 - fu) * 0.5;
        vert(m, [side > 0 ? x : x, y, side * z], [0, 0, side], u, fv, REGION.LABEL);
      }
    }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i;
        const b = a + 1;
        const c = a + nu + 1;
        const e = c + 1;
        if (side > 0) {
          tri(m, a, c, b);
          tri(m, b, c, e);
        } else {
          tri(m, a, b, c);
          tri(m, b, e, c);
        }
      }
  }
  recomputeNormals(m, 1e-4);
  return m;
}

function pillowArch(id: string, sealFrac: number, puff: number, mat: ArchetypeMaterial): Archetype {
  return {
    id,
    mat,
    build: (s, lod) => pillowMesh(s, lod, sealFrac, puff),
    label: (s) => ({
      w: 2 * s[0],
      h: s[1],
      faces: { front: [0, 0, 0.5, 1], back: [0.5, 0, 1, 1] },
      kind: 'pillow',
    }),
    silhouette: (s) => {
      const seal = Math.min(0.03, s[1] * sealFrac);
      return [
        [-s[0] / 2, 0],
        [s[0] / 2, 0],
        [s[0] / 2, seal],
        [(s[0] / 2) * 0.97, s[1] / 2],
        [s[0] / 2, s[1] - seal],
        [s[0] / 2, s[1]],
        [-s[0] / 2, s[1]],
        [-s[0] / 2, s[1] - seal],
        [(-s[0] / 2) * 0.97, s[1] / 2],
        [-s[0] / 2, seal],
      ];
    },
  };
}

/** Deformed rounded box: puffy faces (rice pouch), folded top (paper flour bag), dome (loaf). */
function softBox(
  id: string,
  radius: number,
  mat: ArchetypeMaterial,
  deform: (p: number[], s: V3) => void,
  flatSeg = 4,
): Archetype {
  return {
    id,
    mat,
    build(s, lod) {
      const m = emptyMesh();
      const net = boxNet(s[0], s[1], s[2]);
      roundedBox(m, s[0], s[1], s[2], {
        radius,
        seg: lod ? 1 : 2,
        flatSeg: lod ? 1 : flatSeg,
        net,
        deform: (p) => deform(p, s),
      });
      if (lod === 0) recomputeNormals(m, 1e-5);
      return m;
    },
    label: (s) => ({
      w: 2 * s[0] + 2 * s[2],
      h: s[1] + 2 * s[2],
      faces: boxNet(s[0], s[1], s[2]),
      kind: 'box',
    }),
    silhouette: rectSil,
  };
}

const bagRice = softBox(
  'bag_rice',
  0.012,
  { label: M(0.3), body: M(0.3), cap: M(0.3), metal: M(0.3, 1), grain: 0.5 },
  (p, s) => {
    const [w, h, d] = s;
    const fx = 1 - Math.pow((2 * p[0]!) / w, 2);
    const fy = Math.sin(Math.PI * Math.min(1, Math.max(0, p[1]! / h)));
    p[2]! *= 1 + 0.18 * Math.max(0, fx) * fy;
    // seal at the top: flatten the last 6% of the height
    if (p[1]! > h * 0.94) p[2]! *= 0.3;
    void d;
  },
);

const bagFlour = softBox(
  'bag_flour',
  0.006,
  { label: M(0.82), body: M(0.85), cap: M(0.8), metal: M(0.3, 1), grain: 0.35 },
  (p, s) => {
    const [w, h] = s;
    const t = (p[1]! - h * 0.86) / (h * 0.14);
    if (t > 0) p[2]! *= 1 - 0.82 * Math.min(1, t);
    const fx = 1 - Math.pow((2 * p[0]!) / w, 2);
    p[2]! *= 1 + 0.06 * Math.max(0, fx) * Math.sin(Math.PI * Math.min(1, p[1]! / h));
  },
);

/** Bread loaf (baton/bo'lka): domed top with slash marks; crust texture in the atlas net. */
const loaf = softBox(
  'loaf',
  0.03,
  { label: M(0.72), body: M(0.75), cap: M(0.8), metal: M(0.3, 1), grain: 0.4 },
  (p, s) => {
    const [w, h, d] = s;
    const fx = Math.max(0, 1 - Math.pow((2 * p[0]!) / w, 2));
    const fz = Math.max(0, 1 - Math.pow((2 * p[2]!) / d, 4));
    if (p[1]! > h * 0.45) {
      p[1]! += h * 0.12 * fx * fz * ((p[1]! - h * 0.45) / (h * 0.55));
      // diagonal slashes
      const k = Math.sin((p[2]! / d) * Math.PI * 9 + (p[0]! / w) * 4);
      if (k > 0.82 && fx > 0.35) p[1]! -= (0.004 * (k - 0.82)) / 0.18;
    }
    p[0]! *= 1 + 0.06 * Math.max(0, 1 - Math.pow(p[1]! / (h * 0.5) - 1, 2));
  },
  6,
);

/** Egg carton (pulp): lid with cup bumps along the length. */
const eggTray = softBox(
  'egg_tray',
  0.012,
  { label: M(0.9), body: M(0.9), cap: M(0.9), metal: M(0.3, 1), grain: 0.6 },
  (p, s) => {
    const [w, h, d] = s;
    if (p[1]! > h * 0.75) {
      const cols = Math.max(2, Math.round(w / 0.05));
      const rows = Math.max(1, Math.round(d / 0.05));
      const bx = Math.cos(((p[0]! / w) * cols + 0.5) * Math.PI * 2);
      const bz = Math.cos(((p[2]! / d) * rows + (rows % 2 ? 0.5 : 0)) * Math.PI * 2);
      p[1]! += 0.006 * (bx * 0.5 + 0.5) * (bz * 0.5 + 0.5) - 0.003;
    }
  },
  7,
);

/** Meat/cheese tray: foam/PET tray (BODY), domed content under film, printed sticker in the net top. */
const tray: Archetype = {
  id: 'tray',
  mat: { label: M(0.22), body: M(0.5), cap: M(0.4), metal: M(0.3, 1), grain: 0.1 },
  build(s, lod) {
    const [w, h, d] = s;
    const m = emptyMesh();
    // tray base: shallow box (body colour)
    roundedBox(m, w, h * 0.55, d, { radius: 0.01, seg: lod ? 1 : 2, region: REGION.BODY });
    // content dome: the label tile's top face is the whole tile (meat texture + sticker)
    const net: Net = {
      top: [0, 0, 1, 1],
      front: [0, 0.9, 1, 1],
      back: [0, 0, 1, 0.1],
      left: [0, 0, 0.1, 1],
      right: [0.9, 0, 1, 1],
      bottom: [0, 0, 1, 1],
    };
    const c = emptyMesh();
    roundedBox(c, w * 0.9, h * 0.6, d * 0.88, {
      radius: Math.min(0.012, h * 0.25),
      seg: lod ? 1 : 2,
      flatSeg: lod ? 1 : 4,
      net,
      deform: (p) => {
        const fx = Math.max(0, 1 - Math.pow((2 * p[0]!) / (w * 0.9), 2));
        const fz = Math.max(0, 1 - Math.pow((2 * p[2]!) / (d * 0.88), 2));
        if (p[1]! > h * 0.3) p[1]! += h * 0.3 * fx * fz;
      },
    });
    if (lod === 0) recomputeNormals(c, 1e-5);
    append(m, c, [0, h * 0.12, 0]);
    return m;
  },
  label: (s) => ({ w: s[0], h: s[2], faces: { top: [0, 0, 1, 1] }, kind: 'planar' }),
  silhouette: (s) => [
    [-s[0] / 2, 0],
    [s[0] / 2, 0],
    [s[0] / 2, s[1] * 0.6],
    [s[0] * 0.3, s[1]],
    [-s[0] * 0.3, s[1]],
    [-s[0] / 2, s[1] * 0.6],
  ],
};

/** Detergent jug: rounded body with tapered shoulder, rear handle and a big cap. */
const detergent: Archetype = {
  id: 'detergent',
  mat: { label: M(0.3), body: M(0.38), cap: M(0.36), metal: M(0.3, 1), grain: 0.15 },
  build(s, lod) {
    const [w, h, d] = s;
    const m = emptyMesh();
    const bodyH = h * 0.86;
    const net = boxNet(w, bodyH, d);
    roundedBox(m, w, bodyH, d, {
      radius: Math.min(0.02, d * 0.3),
      seg: lod ? 1 : 3,
      flatSeg: lod ? 1 : 3,
      net,
      deform: (p, n, face) => {
        // shoulder taper over the top 22%
        const t = (p[1]! - bodyH * 0.78) / (bodyH * 0.22);
        if (t > 0) {
          p[0]! *= 1 - 0.25 * t;
          p[2]! = p[2]! * (1 - 0.35 * t) - 0.002 * t;
        }
        void n;
        void face;
      },
    });
    // only the front/back panels carry print; sides and shoulders take the body colour
    for (let i = 0; i < m.region.length; i++) {
      const nz = m.nor[i * 3 + 2]!;
      if (Math.abs(nz) < 0.75) m.region[i] = REGION.BODY;
    }
    if (lod === 0) recomputeNormals(m, 1e-5);
    // cap on the front half, handle bridge at the back
    cap(m, w * 0.22, bodyH * 0.99, d * 0.05, Math.min(0.03, w * 0.17), h - bodyH + 0.002, lod);
    const hnd = emptyMesh();
    roundedBox(hnd, w * 0.14, h * 0.2, d * 0.32, {
      radius: 0.008,
      seg: lod ? 1 : 2,
      region: REGION.BODY,
    });
    append(m, hnd, [-w * 0.28, bodyH * 0.78, -d * 0.12]);
    return m;
  },
  label: (s) => {
    const bh = s[1] * 0.86;
    return { w: 2 * s[0] + 2 * s[2], h: bh + 2 * s[2], faces: boxNet(s[0], bh, s[2]), kind: 'box' };
  },
  silhouette: (s) => [
    [-s[0] / 2, 0],
    [s[0] / 2, 0],
    [s[0] / 2, s[1] * 0.67],
    [s[0] * 0.38, s[1] * 0.86],
    [s[0] * 0.38, s[1]],
    [s[0] * 0.05, s[1]],
    [s[0] * 0.05, s[1] * 0.86],
    [-s[0] * 0.38, s[1] * 0.86],
    [-s[0] / 2, s[1] * 0.67],
  ],
};

// ------------------------------------------------------------------------------------------------

const carton: ArchetypeMaterial = {
  label: M(0.62),
  body: M(0.6),
  cap: M(0.4),
  metal: M(0.3, 1),
  grain: 0.25,
};

export const ARCHETYPES: Record<string, Archetype> = {
  brick: netBox('brick', 0.004, 2, carton, (m, s, lod) => {
    if (s[1] > s[0] * 1.6 && s[0] > 0.055)
      cap(m, -s[0] * 0.18, s[1] - 0.001, s[2] * 0.12, 0.013, 0.014, lod);
  }),
  box: netBox('box', 0.0025, 2, { ...carton, label: M(0.55) }),
  bottle_pet: bottlePet,
  bottle_hdpe: bottleHdpe,
  bottle_glass: bottleGlass,
  oil_bottle: oilBottle,
  can,
  jar,
  tub,
  flat_bottle: flatBottle,
  detergent,
  bag_flour: bagFlour,
  bag_rice: bagRice,
  pillow_chips: pillowArch('pillow_chips', 0.09, 1, {
    label: M(0.26),
    body: M(0.3),
    cap: M(0.3),
    metal: M(0.3, 1),
    grain: 0.7,
  }),
  sachet: pillowArch('sachet', 0.08, 0.4, {
    label: M(0.32),
    body: M(0.3),
    cap: M(0.3),
    metal: M(0.3, 1),
    grain: 0.5,
  }),
  egg_tray: eggTray,
  tray,
  chub,
  loaf,
  round_bread: roundBread,
};

export const DEFAULT_MAT = DEF_MAT;
export type { Face, MeshData };
