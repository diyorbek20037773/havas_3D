/**
 * AgX matched to Blender's "AgX" view transform (look None), so the web frame reads like the Cycles
 * reference renders (CLAUDE.md §2 rule 10, stage 4 "calibrate against the Blender renders").
 *
 * three r187 `agxToneMapping` uses the same Rec.2020 inset/outset matrices and log2 range but its
 * sigmoid approximation is flatter: mid grey 0.18 -> 0.50 display (Blender 0.46), 0.05 -> 0.27 (0.23).
 * That lifted shadows and washed the store out. The sigmoid below is a degree-6 fit of Blender 5.3's
 * grey response (sampled by saving a linear ramp through its OCIO AgX transform), expressed in the same
 * normalised log2 domain: max grey error 0.012 display, saturated colours 0.03-0.05 (three's: 0.05-0.09).
 */
import { Fn, clamp, float, log2, mat3, max, pow, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';

type V3 = ReturnType<typeof vec3>;

const SRGB_TO_REC2020 = mat3(
  vec3(0.6274, 0.0691, 0.0164),
  vec3(0.3293, 0.9195, 0.088),
  vec3(0.0433, 0.0113, 0.8956),
);
const REC2020_TO_SRGB = mat3(
  vec3(1.6605, -0.1246, -0.0182),
  vec3(-0.5876, 1.1329, -0.1006),
  vec3(-0.0728, -0.0083, 1.1187),
);
const INSET = mat3(
  vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
  vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
  vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859),
);
const OUTSET = mat3(
  vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
  vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
  vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405),
);
const MIN_EV = -12.47393;
const MAX_EV = 4.026069;
/** Blender AgX sigmoid fit, highest power first (t^6 ... t^0). */
const SIGMOID = [38.329337, -109.578703, 110.872185, -47.463691, 9.393572, -0.550681, 0.009596];

/** Linear sRGB (scene-referred) -> linear sRGB display (apply the sRGB OETF afterwards). */
export const blenderAgX = Fn(([colorIn, exposure]: [Node, Node]) => {
  const c = vec3(colorIn as never)
    .mul(exposure as never)
    .toVar() as unknown as V3;
  c.assign(SRGB_TO_REC2020.mul(c));
  c.assign(INSET.mul(c));
  c.assign(max(c, 1e-10));
  c.assign(log2(c));
  c.assign(c.sub(MIN_EV).div(MAX_EV - MIN_EV));
  c.assign(clamp(c, 0, 1));
  // Horner
  let p = vec3(float(SIGMOID[0]!)) as unknown as V3;
  for (let i = 1; i < SIGMOID.length; i++) p = p.mul(c).add(SIGMOID[i]!) as unknown as V3;
  c.assign(p);
  c.assign(OUTSET.mul(c));
  c.assign(pow(max(vec3(0), c), vec3(2.2)));
  c.assign(REC2020_TO_SRGB.mul(c));
  c.assign(clamp(c, 0, 1));
  return c;
});
