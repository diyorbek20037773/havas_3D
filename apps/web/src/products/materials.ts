/**
 * Product materials (CLAUDE.md §2 rule 7), TSL node materials shared by all instances of an archetype.
 * Per-instance data (see INSTANCE_STRIDE) picks the label tile, body/cap colours, highlight and shade.
 * Regions (vertex attribute `region`): 0 label print, 1 body colour, 2 cap colour, 3 clear shell, 4 bare metal.
 */
import { DoubleSide, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Vector4, type Node, type Texture, type TextureNode } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cross,
  dFdx,
  dFdy,
  dot,
  faceDirection,
  float,
  fract,
  fwidth,
  length,
  max,
  mix,
  mx_noise_float,
  normalLocal,
  normalView,
  normalWorld,
  positionGeometry,
  positionLocal,
  positionView,
  positionViewDirection,
  positionWorld,
  pow,
  reflect,
  saturate,
  select,
  sign,
  sin,
  smoothstep,
  texture,
  time,
  transformNormalByInverseViewMatrix,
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
  // packs stand shoulder to shoulder: the side faces (mesh X) mostly see the neighbouring pack, and the
  // base sits in the contact shadow on the deck (rule 5)
  const side = smoothstep(0.55, 0.95, abs(normalLocal.x));
  const sideOcc = mix(float(1), float(0.62), side);
  const base = mix(float(0.45), float(1), smoothstep(0.0, 0.1, y));
  return base.mul(sideOcc).mul(iMisc.x).mul(top);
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
  // liquid depth (Beer-Lambert stand-in): iBody.rgb is the tint of ~1 bottle diameter of liquid; the
  // view ray crosses more liquid through the middle than at the silhouette, so the centre is deeper
  // and the edges lighter and more saturated, like oil or cola held against the light
  const path = facing.mul(1.1).add(0.35);
  const tint = pow(max(iBody.rgb, vec3(0.002)), vec3(path));
  m.colorNode = tint.mul(iMisc.x).mul(0.22);
  m.opacityNode = clamp(iBody.w.add(fres.mul(0.62)), 0, 0.96);
  m.roughnessNode = uniform(c.rough);
  m.metalnessNode = float(0);
  // light passing through the bottle from behind and above (the shelf back and the ceiling LEDs),
  // filtered by the liquid; a transparent pass cannot read the screen behind it, so use the probes
  const vW = cameraPosition.sub(positionWorld).normalize();
  const back = probeIrradiance(vW.negate()).mul(0.55).add(probeIrradiance(vec3(0, 1, 0)).mul(0.45));
  // through the middle the light from behind comes straight through; towards the silhouette the
  // refraction bends the view onto the darker shelf and neighbours, so the edges darken
  const transmitted = tint.mul(back).mul(iMisc.x).mul(pow(facing, 0.8)).mul(0.5);
  // thin-wall highlight: grazing angles pick up a soft sheen of the bright store (cheap stand-in for
  // the specular of the environment the transparent pass cannot get from screen space)
  const sheen = probeIrradiance(normalWorld).mul(0.6).add(0.25).mul(fres.mul(0.45));
  m.emissiveNode = highlight()
    .add(probeDiffuse(m.colorNode))
    .add(transmitted)
    .add(vec3(0.9, 0.92, 0.95).mul(sheen));
  return m;
}

/** Micro detail of produce skins: 1 = full, 0 = off (low tier: saves the per-pixel noise contrast). */
export const produceDetail = uniform(1);

/**
 * Bump from a procedural height (Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU"): the
 * height's screen-space derivatives tilt the view-space normal. No UVs or tangents needed.
 */
function bumpFromHeight(h: Node<'float'>, n: Node<'vec3'>): Node<'vec3'> {
  const sx = dFdx(positionView);
  const sy = dFdy(positionView);
  const r1 = cross(sy, n);
  const r2 = cross(n, sx);
  const det = dot(sx, r1).mul(faceDirection);
  const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
  return abs(det).mul(n).sub(grad).normalize();
}

/**
 * Loose produce (rule 7): vertex colours x per-instance tint, plus procedural skin from per-instance
 * parameters (produce.ts ProduceSkin):
 *   iLabel = [bump, freq (1/m), warp (m), speck]   iCap = [rough, mottle, -, highlight]
 *   iBody = tint                                   iMisc = [shade, seed, pile occlusion, -]
 * Every unit gets its own low-frequency shape warp (vertex), mottling, spots and micro-normal (pores,
 * lenticels, potato eyes) seeded by the instance, and an occlusion term that darkens the faces turned
 * towards the pile (contact shadow between pieces, rule 5).
 */
export function produceMaterial(): MeshStandardNodeMaterial {
  const m = withEnvDiffuse(new MeshStandardNodeMaterial(), probeWeight.oneMinus());
  const vc = vertexColor();
  const seed = iMisc.y;
  const so = vec3(seed.mul(0.731), seed.mul(0.377), seed.mul(0.519));
  // vertex: per-instance shape irregularity along the (instance-space) normal
  const warp = mx_noise_float(positionGeometry.mul(24).add(so)).mul(iLabel.z);
  m.positionNode = positionLocal.add(normalLocal.normalize().mul(warp));

  // fragment: mesh-space coordinates keep the pattern glued to the fruit
  const p = positionGeometry.add(so);
  const freq = iLabel.y;
  // fade micro detail out where a pore is smaller than ~2 px (no sparkle at distance)
  const px = length(fwidth(positionGeometry));
  const fade = float(1).sub(smoothstep(0.18, 0.5, px.mul(freq))).mul(produceDetail);
  // second, coarser skin octave (orange-peel dimples, apple russet, potato skin): ~3x the pore size, so it
  // still reads at 1 m where the pores themselves are sub-pixel
  const fade2 = float(1).sub(smoothstep(0.25, 0.7, px.mul(freq).mul(0.3))).mul(produceDetail);
  const coarse = mx_noise_float(p.mul(freq.mul(0.3)).add(5.7));
  // faint per-piece blotches (blush, bruises, ripeness) at two scales
  const mottle = mx_noise_float(p.mul(38)).add(mx_noise_float(p.mul(11).add(3.1)).mul(0.8)).mul(iCap.y);
  const spotN = mx_noise_float(p.mul(freq.mul(0.42)).add(11.3));
  const spot = smoothstep(0.42, 0.62, spotN).mul(fade.mul(0.7).add(0.3));
  const fine = mx_noise_float(p.mul(freq));
  const speck = iLabel.w;
  const tone = float(1).add(mottle).add(spot.mul(speck)).add(coarse.mul(0.04).mul(fade2));
  // per-piece blush: one broad, smooth patch of warmer / cooler colour (sun side of an apple, the greener
  // shoulder of a tomato or orange), scaled by the skin's mottle amount
  const blushN = mx_noise_float(p.mul(9).add(seed.mul(0.13)));
  const blush = smoothstep(-0.25, 0.45, blushN).sub(0.4).mul(iCap.y).mul(1.6);
  const blushTint = vec3(float(1).add(blush.mul(0.55)), float(1).add(blush.mul(0.05)), float(1).sub(blush.mul(0.45)));
  const albedo0 = vc.rgb.mul(iBody.rgb).mul(vc.a).mul(iMisc.x).mul(clamp(tone, 0.35, 1.6)).mul(max(blushTint, vec3(0.3)));
  // faces turned down / sideways into the pile see the neighbouring pieces, not the ceiling
  const faceOcc = mix(float(1), smoothstep(-0.7, 0.45, normalWorld.y).mul(0.5).add(0.5), iMisc.z);
  // depth below the pile surface (iMisc.w = its world height over this piece, iCap.z = 1 / piece height):
  // the lower parts of a piece only get the light that leaks down between its neighbours (rule 5)
  const depth = iMisc.w.sub(positionWorld.y).mul(iCap.z);
  const pileOcc = mix(float(1), float(0.22), smoothstep(0.08, 0.7, depth));
  const occ = faceOcc.mul(pileOcc);
  const albedo = albedo0.mul(occ);
  m.colorNode = albedo;
  // pores/lenticels: dimples in the height; spots are slightly raised (eyes are sunken)
  // amplitude ~ bump * 0.08 / freq -> peak slope ~ 0.5 * bump, independent of the pore size
  const hFine = fine.mul(0.6).add(spot.mul(sign(speck)).mul(0.4)).mul(fade).mul(float(0.08).div(freq));
  const hCoarse = coarse.mul(fade2).mul(float(0.08 * 0.55).div(freq.mul(0.3)));
  const h = hFine.add(hCoarse).mul(iLabel.x);
  const nView = bumpFromHeight(h, normalView);
  m.normalNode = nView;
  // glossier where the skin is smooth, duller on spots; patchy wax (coarse octave); per-instance offset.
  // Pores below pixel size still scatter: the faded-out bump turns into roughness (no plastic-smooth skin at
  // distance)
  const rough = iCap.x
    .add(fract(seed.mul(0.618)).sub(0.5).mul(0.1))
    .add(spot.mul(abs(speck)).mul(0.25))
    .add(fine.mul(0.04))
    .add(coarse.mul(0.07))
    .add(float(1).sub(fade).mul(iLabel.x).mul(0.12));
  const roughC = clamp(rough, 0.12, 1);
  m.roughnessNode = roughC;
  m.metalnessNode = float(0);
  // specular is occluded in the crevices too (cheap: scale by the same pile occlusion)
  m.aoNode = occ;
  m.emissiveNode = highlight().add(probeDiffuse(albedo)).add(ledHighlight(nView, roughC, occ));
  return m;
}

/** Ceiling LED lines (store_layout.json ceiling.lightLines: y 3.55 m, mostly along z, ~3.2 m apart in x). */
const LED_Y = 3.55;
const LED_X0 = 1.9;
const LED_PERIOD = 3.2;
/** LED line radiance relative to the up-facing probe light (E/pi) under it. */
export const produceLedGain = uniform(8);

/**
 * Glossy reflection of the ceiling LED lines on produce skins (rule 7: wax, gloss). The store HDR holds the
 * lines too, but they are a few texels wide in the 2048 equirect and the PMREM blurs them away at skin
 * roughness (0.15-0.45), which left every piece matte. Analytic stand-in: the reflected ray is intersected
 * with the ceiling plane and tested against the line pattern; the streak widens (and dims) with roughness
 * and distance; Schlick fresnel; scaled by the local up-facing probe light (dark under shelves) and the
 * pile occlusion.
 */
function ledHighlight(nView: Node<'vec3'>, rough: Node<'float'>, occ: Node<'float'>): Node<'vec3'> {
  const nW = transformNormalByInverseViewMatrix(nView, cameraViewMatrix);
  const vW = cameraPosition.sub(positionWorld).normalize();
  const r = reflect(vW.negate(), nW);
  const t = float(LED_Y).sub(positionWorld.y).div(max(r.y, 0.05));
  const hitX = positionWorld.x.add(r.x.mul(t));
  const d = abs(fract(hitX.sub(LED_X0).div(LED_PERIOD).add(0.5)).sub(0.5)).mul(LED_PERIOD);
  const w = float(0.05).add(rough.mul(rough).mul(t).mul(1.2));
  const streak = float(1).sub(smoothstep(w.mul(0.35), w, d)).mul(float(0.05).div(w));
  // only the lines nearly overhead (a convex skin reflects the whole ceiling; more lines read as stripes)
  const up = smoothstep(0.4, 0.8, r.y);
  const fres = float(0.04).add(pow(float(1).sub(saturate(dot(nW, vW))), 5).mul(0.96));
  return probeIrradiance(vec3(0, 1, 0)).mul(produceLedGain).mul(streak.mul(up).mul(fres).mul(occ));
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
  // uv in [0,1]^2; iMisc.zw = half-size in metres of the footprint, iMisc.x = strength, iMisc.y = mode
  const p = uv().sub(0.5).mul(2).abs();
  const half = vec2(iMisc.z, iMisc.w);
  const metric = p.mul(half);
  const inset = max(half.sub(0.012), vec2(0.001));
  const d = length(max(metric.sub(inset), vec2(0)));
  const core = float(1).sub(smoothstep(0.0, 0.016, d));
  // iMisc.y = 1: a gradient quad (shadow the packs throw back onto the deck, or onto the back panel),
  // darkest along uv.y = 1 (the edge touching the packs), soft at the sides
  const ex = float(1).sub(smoothstep(half.x.sub(0.03), half.x, metric.x));
  const ramp = pow(uv().y, 1.7).mul(ex);
  const a = select(iMisc.y.greaterThan(0.5), ramp, core).mul(iMisc.x);
  m.colorNode = vec3(0.0);
  m.opacityNode = a;
  return m;
}
