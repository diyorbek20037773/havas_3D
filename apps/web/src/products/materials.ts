/**
 * Product materials (CLAUDE.md §2 rule 7), TSL node materials shared by all instances of an archetype.
 * Per-instance data (see INSTANCE_STRIDE) picks the label tile, body/cap colours, highlight and shade.
 * Regions (vertex attribute `region`): 0 label print, 1 body colour, 2 cap colour, 3 clear shell, 4 bare metal.
 */
import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector4, type Texture, type TextureNode } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  dFdx,
  dFdy,
  dot,
  float,
  fract,
  length,
  max,
  mix,
  normalView,
  normalWorld,
  positionGeometry,
  positionViewDirection,
  pow,
  select,
  sin,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
  vec2,
  vec3,
  vertexColor,
} from 'three/tsl';
import type { ArchetypeMaterial } from './archetypes';
import { probeIrradiance, probeWeight } from '../world/probes';
import { withEnvDiffuse } from '../world/envDiffuse';

/** Baked probe light (diffuse, E/pi) for a surface of albedo `col` and metalness `metal` (0 before probes load). */
function probeDiffuse(col: unknown, metal: unknown = 0) {
  const k = typeof metal === 'number' ? float(1 - metal) : float(1).sub(metal as never);
  return (col as ReturnType<typeof vec3>).mul(probeIrradiance(normalWorld)).mul(k);
}

/** Floats per instance in the interleaved instance buffer. */
export const INSTANCE_STRIDE = 16;
/** Attribute names and offsets inside the interleaved buffer. */
export const INSTANCE_ATTRS = [
  ['iLabel', 0],
  ['iCap', 4],
  ['iBody', 8],
  ['iMisc', 12],
] as const;

const iLabel = attribute('iLabel', 'vec4');
const iCap = attribute('iCap', 'vec4');
const iBody = attribute('iBody', 'vec4');
const iMisc = attribute('iMisc', 'vec4');
const region = attribute('region', 'float');

/** Every node sampling the label atlas, so a sharper atlas can be swapped in after load. */
const atlasNodes = new Set<TextureNode>();
function atlasTex(atlas: Texture, uvNode: Parameters<typeof texture>[1]) {
  const n = texture(atlas, uvNode);
  atlasNodes.add(n as unknown as TextureNode);
  return n;
}
/** Point all product materials at a new atlas texture (same UV layout, e.g. 2048 -> 4096). */
export function setAtlasTexture(t: Texture): void {
  for (const n of atlasNodes) n.value = t;
}

/** Warm pulsing glow + rim for highlighted products (recipes, search). */
function highlight() {
  const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2);
  const pulse = sin(time.mul(3.2)).mul(0.5).add(0.5);
  return vec3(1.0, 0.78, 0.32).mul(iCap.w).mul(rim.mul(1.6).add(0.12)).mul(pulse.mul(0.7).add(0.3));
}

/** Bottom-of-pack occlusion (contact darkening) in mesh space, and the per-instance shade. */
function occlusion(refH: number) {
  const y = positionGeometry.y.div(uniform(refH));
  // iMisc.z: how open the space above the pack is (1 = top shelf, lower = a shelf right above it);
  // up-facing surfaces under a shelf only see the shelf's underside, not the ceiling LEDs
  const up = smoothstep(0.35, 0.95, normalWorld.y);
  const top = mix(float(1), iMisc.z, up);
  return mix(float(0.62), float(1), smoothstep(0.0, 0.07, y)).mul(iMisc.x).mul(top);
}

/*
 * Per-archetype parameters are uniforms, not constants: every archetype then produces the same
 * shader code, so WebGPU compiles ONE opaque and ONE clear pipeline instead of one per archetype
 * (each D3D12/Metal pipeline compile costs ~0.2-0.3 s and stalls frames).
 */
export function opaqueMaterial(atlas: Texture, mat: ArchetypeMaterial, refH: number): MeshStandardNodeMaterial {
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
  const u = {
    rough: uniform(new Vector4(mat.label.rough, mat.body.rough, mat.cap.rough, mat.metal.rough)),
    metal: uniform(new Vector4(mat.label.metal, mat.body.metal, mat.cap.metal, mat.metal.metal)),
    grain: uniform(0.16 * (mat.grain ?? 0.15) + 0.04),
    aniso: uniform(mat.anisotropy ?? 0),
  };
  const isL = region.lessThan(0.5);
  const isB = region.lessThan(1.5);
  const isC = region.lessThan(2.5);
  const labelUV = iLabel.xy.add(uv().mul(iLabel.zw));
  const print = atlasTex(atlas, labelUV);
  const metalCol = vec3(0.62, 0.63, 0.64);
  const base = select(isL, print.rgb, select(isB, iBody.rgb, select(isC, iCap.rgb, metalCol)));
  const albedo = base.mul(occlusion(refH));
  m.colorNode = albedo;

  // micro variation without per-pixel noise (fill-rate bound on phones): every pack gets its own
  // sheen from the instance seed; film/paper grain comes from the print itself (atlas grain layer)
  const seedVar = fract(iMisc.y.mul(0.618)).sub(0.5);
  // brushed aluminium (cans): fine streaks running around the can, cheap sine bands across height
  const yb = positionGeometry.y.mul(1900).add(iMisc.y);
  const brushed = sin(yb).mul(sin(yb.mul(0.37).add(1.3))).mul(0.5).mul(u.aniso);
  // ink is slightly glossier than unprinted stock: darker print -> a touch smoother
  const ink = float(1).sub(dot(print.rgb, vec3(0.333)));
  const roughLabel = u.rough.x.add(seedVar.mul(u.grain)).add(brushed.mul(0.1)).sub(ink.mul(0.06));
  const roughMetal = u.rough.w.add(seedVar.mul(0.06)).add(brushed.mul(0.18));
  m.roughnessNode = clamp(select(isL, roughLabel, select(isB, u.rough.y, select(isC, u.rough.z, roughMetal))), 0.04, 1);
  const metal = select(isL, u.metal.x, select(isB, u.metal.y, select(isC, u.metal.z, u.metal.w)));
  m.metalnessNode = metal;
  m.emissiveNode = highlight().add(probeDiffuse(albedo, metal));
  return m;
}

/** Clear PET / glass shell: tinted, glossy, fresnel-weighted opacity (cheap transmission stand-in). */
export function clearMaterial(mat: ArchetypeMaterial): MeshStandardNodeMaterial {
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  const c = mat.clear ?? { opacity: 0.2, rough: 0.05 };
  const facing = abs(dot(normalView, positionViewDirection));
  const fres = pow(float(1).sub(facing), 3);
  m.colorNode = iBody.rgb.mul(iMisc.x);
  m.opacityNode = clamp(iBody.w.add(fres.mul(0.62)), 0, 0.96);
  m.roughnessNode = uniform(c.rough);
  m.metalnessNode = float(0);
  // thin-wall highlight: grazing angles pick up a soft sheen of the bright store (cheap stand-in for
  // the specular of the environment the transparent pass cannot get from screen space)
  m.emissiveNode = highlight().add(vec3(0.9, 0.92, 0.95).mul(fres.mul(0.22)));
  return m;
}

/** Loose produce: vertex colours x per-instance tint; roughness per instance (iCap.x). */
export function produceMaterial(): MeshStandardNodeMaterial {
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
  const vc = vertexColor();
  // vertex alpha = cavity/occlusion baked into the mesh; skin variation is in the vertex colours
  const albedo = vc.rgb.mul(iBody.rgb).mul(vc.a).mul(iMisc.x);
  m.colorNode = albedo;
  m.roughnessNode = clamp(iCap.x.add(fract(iMisc.y.mul(0.618)).sub(0.5).mul(0.1)), 0.15, 1);
  m.metalnessNode = float(0);
  m.emissiveNode = highlight().add(probeDiffuse(albedo));
  return m;
}

/** Far LOD card: front print repeated facings x stack, alpha-cut silhouette. */
export function impostorMaterial(atlas: Texture): MeshStandardNodeMaterial {
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
  const rep = vec2(iMisc.z, iMisc.w);
  const u = uv().mul(rep);
  const local = fract(u);
  const tileUV = iLabel.xy.add(local.mul(iLabel.zw));
  // gradients of the continuous coordinate avoid seams at the fract() wrap
  const gx = dFdx(u).mul(iLabel.zw);
  const gy = dFdy(u).mul(iLabel.zw);
  const t = atlasTex(atlas, tileUV).grad(gx, gy);
  // thin dark gaps between neighbouring units
  const edge = smoothstep(0.0, 0.03, local.x).mul(smoothstep(1.0, 0.97, local.x));
  const albedo = t.rgb.mul(iMisc.x).mul(edge.mul(0.35).add(0.65));
  m.colorNode = albedo;
  m.opacityNode = t.a;
  m.alphaTest = 0.5;
  m.roughnessNode = float(0.5);
  m.metalnessNode = float(0);
  m.emissiveNode = highlight().add(probeDiffuse(albedo));
  return m;
}

/** Shelf-edge price cards: printed card stock in a clear PVC rail (slight sheen). */
export function tagMaterial(atlas: Texture): MeshStandardNodeMaterial {
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
  const t = atlasTex(atlas, iLabel.xy.add(uv().mul(iLabel.zw)));
  m.colorNode = t.rgb;
  m.roughnessNode = float(0.32);
  m.metalnessNode = float(0);
  m.emissiveNode = highlight().add(t.rgb.mul(0.05)).add(probeDiffuse(t.rgb));
  return m;
}

/** Soft contact shadow under each block: multiplied darkening (rule 5). */
export function contactMaterial(): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  m.polygonOffsetUnits = -2;
  // uv in [0,1]^2; iMisc.zw = half-size in metres of the footprint, iMisc.x = strength
  const p = uv().sub(0.5).mul(2).abs();
  const half = vec2(iMisc.z, iMisc.w);
  const metric = p.mul(half);
  const inset = max(half.sub(0.012), vec2(0.001));
  const d = length(max(metric.sub(inset), vec2(0)));
  const a = float(1).sub(smoothstep(0.0, 0.014, d)).mul(iMisc.x);
  m.colorNode = vec3(0.0);
  m.opacityNode = a;
  return m;
}
