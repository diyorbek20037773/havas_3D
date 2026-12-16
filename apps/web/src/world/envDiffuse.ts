/**
 * Per-material weight of the environment's DIFFUSE (irradiance) term; the specular term is untouched.
 *
 * In three r187 `EnvironmentNode` adds both `radiance` (reflections) and `iblIrradiance` (diffuse) from
 * the PMREM. Lightmapped store surfaces already carry their diffuse light in the lightmap, and products
 * get theirs from the baked probes, so for them the environment must only add reflections:
 *   withEnvDiffuse(material, 0)                      lightmapped surfaces
 *   withEnvDiffuse(material, probeWeight.oneMinus()) products (full env diffuse until probes load)
 */
import { EnvironmentNode, MeshStandardNodeMaterial, type NodeBuilder } from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';

type V3Node = ReturnType<typeof vec3>;

class ScaledDiffuseEnvironmentNode extends EnvironmentNode {
  constructor(
    envNode: Node,
    private readonly weight: Node,
  ) {
    super(envNode);
  }
  override setup(builder: NodeBuilder): Node | null | undefined {
    const ctx = builder.context as unknown as { iblIrradiance: V3Node };
    const real = ctx.iblIrradiance;
    const tmp = vec3(0).toVar('envDiffuseScaled') as unknown as V3Node;
    ctx.iblIrradiance = tmp;
    let out: Node | null | undefined;
    try {
      out = super.setup(builder);
    } finally {
      ctx.iblIrradiance = real;
    }
    real.addAssign(tmp.mul(this.weight as never));
    return out;
  }
}

export function withEnvDiffuse<T extends MeshStandardNodeMaterial>(m: T, weight: Node | number): T {
  const w: Node = typeof weight === 'number' ? float(weight) : weight;
  const base = MeshStandardNodeMaterial.prototype.setupEnvironment;
  m.setupEnvironment = function (this: T, builder: NodeBuilder) {
    const env = base.call(this, builder) as EnvironmentNode | null;
    return env?.envNode ? new ScaledDiffuseEnvironmentNode(env.envNode, w) : null;
  } as T['setupEnvironment'];
  return m;
}
