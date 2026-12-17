/**
 * Baked irradiance probes for the dynamic products (CLAUDE.md §7: products are not in the lightmap).
 *
 * content/blender/bake_lightmaps.py bakes a regular grid of "ambient cubes": per probe the Cycles
 * irradiance (as E/pi, the diffuse radiance of a white surface) for the six axis directions. Here
 * they become six small 3D textures sampled trilinearly at the fragment's world position:
 *     E(n)/pi = n.x^2 * (n.x > 0 ? +X : -X) + n.y^2 * (...) + n.z^2 * (...)
 * so a pack under a shelf gets the dim shelf underside above it and the lit aisle in front of it.
 * Until probes are loaded (or on the blockout path) `probeWeight` is 0 and the nodes return black.
 */
import {
  ClampToEdgeWrapping,
  Data3DTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  Vector3,
} from 'three/webgpu';
import { Fn, float, max, positionWorld, select, texture3D, uniform, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { take } from './prefetch';

interface ProbeMeta {
  origin: [number, number, number];
  step: [number, number | null, number];
  ys: number[];
  dims: [number, number, number];
  faces: string[];
  /** "log8": uint8 q, value = 2^(lo + q/255*(hi-lo)) (export_gltf.py); absent: float16. */
  encoding?: 'log8';
  log2Range?: [number, number];
}

function blank(): Data3DTexture {
  const t = new Data3DTexture(new Uint16Array(4), 1, 1, 1);
  t.format = RGBAFormat;
  t.type = HalfFloatType;
  t.needsUpdate = true;
  return t;
}

const faceTex = Array.from({ length: 6 }, () => texture3D(blank(), vec3(0.5)));
const gridOrigin = uniform(new Vector3());
const gridExtent = uniform(new Vector3(1, 1, 1));
const gridDims = uniform(new Vector3(1, 1, 1));
/** 1 once the probe grid is loaded; scales the probe light (debug: window.__havasProbes). */
export const probeWeight = uniform(0);

/** Diffuse radiance factor E(n)/pi at the current fragment (multiply by albedo). */
export const probeIrradiance = Fn(([nWorld]: [Node]) => {
  const n = nWorld as ReturnType<typeof vec3>;
  // texel-centre mapping: grid point i sits at (i + 0.5) / dims
  const g = positionWorld
    .sub(gridOrigin)
    .div(gridExtent)
    .mul(gridDims.sub(1))
    .add(0.5)
    .div(gridDims);
  const s = (i: number) => faceTex[i]!.sample(g).rgb;
  const n2 = n.mul(n);
  const x = select(n.x.greaterThan(0), s(0), s(1)).mul(n2.x);
  const y = select(n.y.greaterThan(0), s(2), s(3)).mul(n2.y);
  const z = select(n.z.greaterThan(0), s(4), s(5)).mul(n2.z);
  return max(x.add(y).add(z), vec3(0)).mul(probeWeight).mul(float(1));
});

/** 8-bit log2 probes -> float16 (the textures filter linearly between probes, so the 4.4 % steps never band). */
function decodeLog8(q: Uint8Array, [lo, hi]: [number, number]): Uint16Array {
  const lut = new Uint16Array(256);
  for (let i = 0; i < 256; i++) lut[i] = DataUtils.toHalfFloat(2 ** (lo + (i / 255) * (hi - lo)));
  const out = new Uint16Array(q.length);
  for (let i = 0; i < q.length; i++) out[i] = lut[q[i]!]!;
  return out;
}

let loading: Promise<boolean> | null = null;

/** Loads probes.json + probes.bin from `base` and binds them; resolves false when absent. */
export function loadProbes(base: string): Promise<boolean> {
  loading ??= (async () => {
    try {
      const [metaRes, binRes] = await Promise.all([
        take(base + 'probes.json'),
        take(base + 'probes.bin'),
      ]);
      if (!metaRes.ok || !binRes.ok) return false;
      const meta = (await metaRes.json()) as ProbeMeta;
      const buf = await binRes.arrayBuffer();
      const half =
        meta.encoding === 'log8'
          ? decodeLog8(new Uint8Array(buf), meta.log2Range ?? [-12, 4])
          : new Uint16Array(buf);
      const [nx, ny, nz] = meta.dims;
      const n = nx * ny * nz;
      if (half.length !== n * 18)
        throw new Error(`probes.bin: ${half.length} values, expected ${n * 18}`);
      const ONE = 0x3c00; // float16 1.0
      for (let f = 0; f < 6; f++) {
        const data = new Uint16Array(n * 4);
        for (let i = 0; i < n; i++) {
          const o = (i * 6 + f) * 3;
          data[i * 4] = half[o]!;
          data[i * 4 + 1] = half[o + 1]!;
          data[i * 4 + 2] = half[o + 2]!;
          data[i * 4 + 3] = ONE;
        }
        // index = ((iz*ny + iy)*nx + ix): x fastest, then y, then z = Data3DTexture (width, height, depth)
        const t = new Data3DTexture(data, nx, ny, nz);
        t.format = RGBAFormat;
        t.type = HalfFloatType;
        t.minFilter = t.magFilter = LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = ClampToEdgeWrapping;
        t.unpackAlignment = 1;
        t.needsUpdate = true;
        faceTex[f]!.value = t;
      }
      const ys = meta.ys;
      const sy = ys.length > 1 ? (ys[ys.length - 1]! - ys[0]!) / (ys.length - 1) : 1;
      gridOrigin.value.set(meta.origin[0], ys[0]!, meta.origin[2]);
      gridExtent.value.set(
        meta.step[0] * Math.max(1, nx - 1),
        sy * Math.max(1, ny - 1),
        meta.step[2] * Math.max(1, nz - 1),
      );
      gridDims.value.set(nx, ny, nz);
      probeWeight.value = 1;
      if (new URLSearchParams(location.search).has('debug'))
        (window as unknown as { __havasProbes?: unknown }).__havasProbes = { probeWeight, meta };
      return true;
    } catch (e) {
      console.warn('probes failed to load', e);
      return false;
    }
  })();
  return loading;
}
