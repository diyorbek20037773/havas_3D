/**
 * Post-processing per quality tier (CLAUDE.md §2 rules 6, 10, 11; §9). Lazy-loaded chunk.
 *
 *   scene pass (MRT: colour, view normal, velocity)
 *     -> GTAO (high, half res) multiplied in
 *     -> SSR on the floor only (medium/high): soft, blurred lamps and shelves, never a mirror
 *     -> bloom on the LED lines only (high threshold, low strength)
 *     -> AA: TRAA (high) / SMAA (medium) in linear, FXAA (low) after the output transform
 *     -> AgX matched to Blender's (agx.ts) + sRGB (renderOutput), subtle vignette, faint sensor grain (last)
 */
import {
  HalfFloatType,
  NoToneMapping,
  Matrix4,
  RenderPipeline,
  UnsignedByteType,
  type Camera,
  type Node,
  type Object3D,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import {
  unpackRGBToNormal,
  packNormalToRGB,
  float,
  frameId,
  getViewPosition,
  hash,
  length,
  mix,
  mrt,
  normalView,
  output,
  pass,
  renderOutput,
  sample,
  screenCoordinate,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
  velocity,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { blenderAgX } from './agx';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import type { TierSpec } from './quality';

/** Tunables (calibrated by eye on the QA shots; the lightmap bake will re-tune them). */
export const POST = {
  /** SSR weight on the floor (x grazing Fresnel x distance fade inside SSRNode): polished tile sheen.
   *  Low: the store HDR already gives the tiles their specular sheen; SSR only adds the local lamps and
   *  shelves (0.6 turned hanging-sign text into white smudges on the aisle floor). */
  floorReflect: 0.3,
  /** Reflection blur: roughness driving the SSR blur mip (0.8: matte-polished tile, no readable shapes). */
  floorBlur: 0.8,
  /** Rays fade out by this distance (m): far signs and lamps do not reflect. */
  ssrMaxDistance: 7,
  aoStrength: 0.75,
  bloomThreshold: 2.2,
  bloomStrength: 0.1,
  bloomRadius: 0.2,
  vignette: 0.16,
  /** Scene-linear white balance before AgX (r, g, b gains): a touch warmer than the 5000-6500 K LED bake,
   *  like a phone camera's auto white balance in a store with warm floors and walls. */
  whiteBalance: [1.045, 1.0, 0.93] as [number, number, number],
  /** Scene-linear saturation before AgX (AgX desaturates bright colours; this restores the packs' colour
   *  without leaving real albedo ranges). */
  saturation: 1.07,
  /** Sensor grain in display space (fraction of full scale in the mid-tones). A clean CG frame has
   *  none; every phone photo has a little, and it breaks up the perfectly smooth gradients. */
  grain: 0.028,
};

export interface Post {
  render(): void;
  /** Compiles `root`'s pipelines for this pipeline's scene pass (render target + MRT layout). */
  precompile(root: Object3D, onProgress: (e: ProgressEvent) => void): Promise<void>;
  dispose(): void;
}

type Disposable = { dispose(): void };

/** Subtle lens vignette in display space. */
function vignette(c: Node): Node {
  const d = length(screenUV.sub(0.5).mul(vec2(1.0, 0.82)));
  const v = mix(float(1), smoothstep(0.85, 0.3, d), POST.vignette);
  return (c as ReturnType<typeof vec4>).mul(vec4(vec3(v), 1));
}

/** Faint luminance grain, new every frame (stronger in the darks like sensor noise, none at white). */
function grain(c: Node): Node {
  const s = screenCoordinate.x.floor().add(screenCoordinate.y.floor().mul(4099));
  const f = float(frameId).mod(61);
  const n = hash(s.add(f.mul(9973)))
    .add(hash(s.add(f.mul(7919)).add(3.0e6)))
    .sub(1);
  const col = c as ReturnType<typeof vec4>;
  const luma = col.rgb.dot(vec3(0.2126, 0.7152, 0.0722));
  const amp = float(POST.grain).mul(float(1).sub(luma.mul(0.7)));
  return vec4(col.rgb.add(n.mul(amp)), col.a);
}

export function createPost(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: Camera,
  spec: TierSpec,
): Post {
  const pipeline = new RenderPipeline(renderer);
  // tone mapping / colour space are applied explicitly (FXAA must run after them)
  pipeline.outputColorTransform = false;
  const owned: Disposable[] = [pipeline];
  const dbg: Record<string, unknown> = { POST };
  if (new URLSearchParams(location.search).has('debug'))
    (window as unknown as { __havasPost?: unknown }).__havasPost = dbg;

  // tone mapping: Blender-matched AgX at the renderer's exposure, then the sRGB output transform
  const exposure = uniform(1).onRenderUpdate(() => renderer.toneMappingExposure);
  const wb = vec3(...POST.whiteBalance);
  const grade = (c: Node): Node => {
    const col = c as ReturnType<typeof vec4>;
    const rgb = col.rgb.mul(wb);
    const luma = rgb.dot(vec3(0.2126, 0.7152, 0.0722));
    return vec4(mix(vec3(luma), rgb, POST.saturation), col.a);
  };
  const toDisplay = (c: Node): Node =>
    renderOutput(blenderAgX(grade(c), exposure) as never, NoToneMapping);

  const scenePass = pass(scene, camera);
  owned.push(scenePass);
  const color = scenePass.getTextureNode('output');
  let hdr: Node = color;

  const needsGBuffer = !!spec.ssr || spec.ao || spec.aa === 'traa';
  if (needsGBuffer) {
    scenePass.setMRT(
      mrt({
        output,
        normal: packNormalToRGB(normalView),
        ...(spec.aa === 'traa' ? { velocity } : {}),
      }),
    );
    scenePass.getTexture('normal').type = UnsignedByteType;
    if (spec.aa === 'traa') scenePass.getTexture('velocity').type = HalfFloatType;
  }
  const depth = scenePass.getTextureNode('depth');
  const normalTex = needsGBuffer ? scenePass.getTextureNode('normal') : null;
  const viewNormal = normalTex ? sample((uv) => unpackRGBToNormal(normalTex.sample(uv).xyz)) : null;

  if (spec.ao && viewNormal) {
    const aoPass = ao(depth, viewNormal, camera);
    aoPass.resolutionScale = 0.5;
    aoPass.radius.value = 0.3;
    aoPass.samples.value = 12;
    // TRAA (same tier) accumulates the per-frame rotated AO noise
    aoPass.useTemporalFiltering = spec.aa === 'traa';
    owned.push(aoPass);
    dbg.ao = aoPass;
    // edge-aware spatial denoise (the half-res GTAO speckles on flat grazing shelf tops otherwise)
    const aoDen = denoise(aoPass.getTextureNode(), depth, viewNormal, camera);
    owned.push(aoDen);
    const occ = (aoDen as unknown as ReturnType<typeof vec4>).r;
    const aoStrength = uniform(POST.aoStrength);
    dbg.aoStrength = aoStrength;
    hdr = (hdr as ReturnType<typeof vec4>).mul(vec4(vec3(mix(float(1), occ, aoStrength)), 1));
  }

  if (spec.ssr && viewNormal && normalTex) {
    // floor-only reflection mask: up-facing pixels at floor height (no material plumbing needed)
    const camWorld = uniform(new Matrix4()).onRenderUpdate(() => camera.matrixWorld);
    const projInv = uniform(new Matrix4()).onRenderUpdate(() => camera.projectionMatrixInverse);
    const floorReflect = uniform(POST.floorReflect);
    dbg.floorReflect = floorReflect;
    const floorMask = sample((uv) => {
      const n = unpackRGBToNormal(normalTex.sample(uv).xyz);
      const ny = camWorld.mul(vec4(n, 0)).y;
      const vp = getViewPosition(uv, depth.sample(uv).r, projInv);
      const wy = camWorld.mul(vec4(vp, 1)).y;
      // no reflection right under the camera: at steep angles a real tile shows almost none (Fresnel),
      // and SSR there only smears the bright cart/banners into white blotches
      return smoothstep(0.85, 0.97, ny)
        .mul(smoothstep(0.06, 0.02, wy))
        .mul(smoothstep(1.6, 4.0, vp.length()))
        .mul(floorReflect);
    });
    const ssrPass = ssr(color, depth, viewNormal, {
      metalnessNode: floorMask,
      roughnessNode: float(POST.floorBlur),
      camera,
    });
    ssrPass.resolutionScale = spec.ssr.scale;
    ssrPass.maxDistance.value = POST.ssrMaxDistance;
    ssrPass.thickness.value = 0.3;
    ssrPass.quality.value = 0.75;
    ssrPass.blurQuality = 2;
    owned.push(ssrPass);
    dbg.ssr = ssrPass;
    // .a of the SSR output is the hit distance, not coverage: add the colour only
    // (clamped: an LED line seen in the floor is a soft sheen, not a second light source)
    hdr = (hdr as ReturnType<typeof vec4>).add(vec4(1, 1, 1, 0).mul(ssrPass.min(0.6)));
  }

  if (spec.bloom) {
    const b = bloom(color, POST.bloomStrength, POST.bloomRadius, POST.bloomThreshold);
    owned.push(b);
    dbg.bloom = b;
    hdr = (hdr as ReturnType<typeof vec4>).add(vec4(1, 1, 1, 0).mul(b));
  }

  let out: Node;
  if (spec.aa === 'traa') {
    const vel = scenePass.getTextureNode('velocity');
    const t = traa(hdr, depth, vel, camera);
    owned.push(t);
    out = grain(vignette(toDisplay(t)));
  } else if (spec.aa === 'smaa') {
    const s = smaa(hdr);
    owned.push(s);
    out = grain(vignette(toDisplay(s)));
  } else {
    const f = fxaa(vignette(toDisplay(hdr)));
    owned.push(f);
    out = grain(f);
  }
  pipeline.outputNode = out;

  return {
    render: () => pipeline.render(),
    precompile: (root, onProgress) => {
      // compileAsync snapshots the render target + MRT synchronously at its start and re-applies
      // them around every chunk; the frame loop in between sees the restored state
      const rt = renderer.getRenderTarget();
      const m = renderer.getMRT();
      renderer.setRenderTarget(scenePass.renderTarget);
      renderer.setMRT(scenePass.getMRT());
      let p: Promise<void>;
      try {
        p = renderer.compileAsync(root, camera, scene, onProgress);
      } finally {
        renderer.setRenderTarget(rt);
        renderer.setMRT(m);
      }
      return p.finally(() => {
        // its last chunk leaves the pass target/MRT behind
        if (renderer.getRenderTarget() === scenePass.renderTarget) renderer.setRenderTarget(rt);
        if (renderer.getMRT() === scenePass.getMRT()) renderer.setMRT(m);
      });
    },
    dispose: () => {
      for (const o of owned) o.dispose();
    },
  };
}
