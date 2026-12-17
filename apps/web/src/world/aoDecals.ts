/**
 * Cheap stand-in for baked AO / contact shadows (CLAUDE.md §2 rule 5) until the Cycles lightmaps
 * exist (stage 3): one merged mesh of darkening gradients (black, vertex alpha), one draw call.
 *   - every shelf surface darkens toward the back (and more under a shelf above)
 *   - a soft strip on the floor around fixture bases
 *   - a soft strip where the walls meet the floor
 * Delete this file when lightmaps land: the bake contains all of it, physically correct.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import { float, vec3, vertexColor } from 'three/tsl';
import { surfaceMatrix, type ShelvesFile } from './shelves';

type P3 = [number, number, number];

class Builder {
  pos: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** Quad strip a0-a1 (edge A) to b0-b1 (edge B) with alphas aA, aB. */
  quad(a0: P3, a1: P3, b0: P3, b1: P3, aA: number, aB: number): void {
    const i = this.pos.length / 3;
    this.pos.push(...a0, ...a1, ...b0, ...b1);
    this.col.push(0, 0, 0, aA, 0, 0, 0, aA, 0, 0, 0, aB, 0, 0, 0, aB);
    this.idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
}

const FIXTURE = new Set([
  'gondola',
  'open_multideck',
  'door_cabinet',
  'bread_rack',
  'produce_table',
  'checkout',
]);

export function buildAoDecals(shelves: ShelvesFile, hall: { width: number; depth: number }): Mesh {
  const b = new Builder();
  const pt = (m: number[], x: number, y: number, z: number): P3 => [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];

  // 1) shelf surfaces: front edge clean, back corner dark (light comes from the aisle, the back panel
  //    and the shelf above block it)
  for (const s of shelves.shelves) {
    if (s.kind === 'produce_table') continue;
    const top = Math.max(...s.levels.map((l) => l.level));
    for (const l of s.levels) {
      const covered = l.level !== top;
      const back = covered ? 0.55 : 0.3;
      const hw = s.width / 2;
      const rows = [
        [0, 0.0],
        [l.depth * 0.45, back * 0.35],
        [l.depth, back],
      ] as const;
      const m0 = surfaceMatrix(s, l, 0, 0);
      for (let r = 0; r < rows.length - 1; r++) {
        const [z0, a0] = rows[r]!;
        const [z1, a1] = rows[r + 1]!;
        // surfaceMatrix: Z points to the customer, so "zBack" is -Z in this frame
        b.quad(
          pt(m0, -hw, 0.0015, -z0),
          pt(m0, hw, 0.0015, -z0),
          pt(m0, -hw, 0.0015, -z1),
          pt(m0, hw, 0.0015, -z1),
          a0,
          a1,
        );
      }
    }
  }

  // 2) floor contact strip around fixture bases
  const y = 0.0025;
  const ring = (x0: number, x1: number, z0: number, z1: number, w: number, a: number): void => {
    b.quad([x0, y, z0], [x1, y, z0], [x0 - w, y, z0 - w], [x1 + w, y, z0 - w], a, 0);
    b.quad([x1, y, z1], [x0, y, z1], [x1 + w, y, z1 + w], [x0 - w, y, z1 + w], a, 0);
    b.quad([x0, y, z1], [x0, y, z0], [x0 - w, y, z1 + w], [x0 - w, y, z0 - w], a, 0);
    b.quad([x1, y, z0], [x1, y, z1], [x1 + w, y, z0 - w], [x1 + w, y, z1 + w], a, 0);
  };
  for (const f of shelves.footprints) {
    if (!FIXTURE.has(f.kind)) continue;
    ring(f.x[0], f.x[1], f.z[0], f.z[1], 0.2, 0.42);
  }

  // 3) wall/floor junction (inside faces of the hall walls)
  const hx = hall.width / 2;
  const hz = hall.depth / 2;
  const w = 0.35;
  const a = 0.3;
  b.quad([-hx, y, -hz], [hx, y, -hz], [-hx + w, y, -hz + w], [hx - w, y, -hz + w], a, 0);
  b.quad([hx, y, hz], [-hx, y, hz], [hx - w, y, hz - w], [-hx + w, y, hz - w], a, 0);
  b.quad([-hx, y, hz], [-hx, y, -hz], [-hx + w, y, hz - w], [-hx + w, y, -hz + w], a, 0);
  b.quad([hx, y, -hz], [hx, y, hz], [hx - w, y, -hz + w], [hx - w, y, hz - w], a, 0);

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(b.pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(b.col), 4));
  g.setIndex(new BufferAttribute(new Uint32Array(b.idx), 1));
  const mat = new MeshBasicNodeMaterial();
  mat.transparent = true;
  mat.depthWrite = false;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  mat.side = DoubleSide; // strip winding is not consistent and the decal is flat anyway
  mat.colorNode = vec3(0);
  mat.opacityNode = vertexColor().a.mul(float(1));
  const mesh = new Mesh(g, mat);
  mesh.name = 'ao-decals';
  mesh.renderOrder = 1;
  return mesh;
}
