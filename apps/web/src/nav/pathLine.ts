import { effect } from '@preact/signals';
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Scene,
} from 'three/webgpu';
import { brand } from '../config/brand';
import { prefersReducedMotion } from '../state/settings';
import { navPath } from './navigator';
import type { Pt } from './layout';

const DASH = 0.35;
const GAP = 0.35;
const WIDTH = 0.14;
const Y = 0.03;
const GROUP_NAME = 'havas-nav';

/** Point and direction at distance s along a polyline. */
export function sampleAt(pts: Pt[], cum: number[], s: number): { p: Pt; d: Pt } {
  let i = 1;
  while (i < pts.length - 1 && (cum[i] as number) < s) i++;
  const a = pts[i - 1] as Pt;
  const b = pts[i] as Pt;
  const seg = (cum[i] as number) - (cum[i - 1] as number) || 1;
  const f = Math.min(1, Math.max(0, (s - (cum[i - 1] as number)) / seg));
  return {
    p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
    d: [(b[0] - a[0]) / seg, (b[1] - a[1]) / seg],
  };
}

/**
 * Animated dashed ribbon on the floor for navPath. Attaches to a group named "havas-nav" if the
 * scene already has one (the 3D side may provide it), otherwise creates it on the scene.
 */
export function createPathLine(scene: Scene): {
  update: (timeSec: number) => void;
  dispose: () => void;
} {
  const group = (scene.getObjectByName(GROUP_NAME) as Group | undefined) ?? new Group();
  group.name = GROUP_NAME;
  if (!group.parent) scene.add(group);

  const geo = new BufferGeometry();
  const mesh = new Mesh(
    geo,
    new MeshBasicMaterial({
      color: brand.orange,
      side: DoubleSide,
      depthWrite: false,
      transparent: true,
      opacity: 0.9,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  group.add(mesh);

  let pts: Pt[] = [];
  let cum: number[] = [];
  let total = 0;
  let pos = new Float32Array(0);
  let maxDashes = 0;

  const stop = effect(() => {
    const np = navPath.value;
    mesh.visible = !!np && np.points.length > 1;
    if (!np || np.points.length < 2) return;
    pts = np.points;
    cum = [0];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as Pt;
      const b = pts[i] as Pt;
      cum.push((cum[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    total = cum[cum.length - 1] as number;
    maxDashes = Math.ceil(total / (DASH + GAP)) + 2;
    pos = new Float32Array(maxDashes * 4 * 3);
    const idx = new Uint32Array(maxDashes * 6);
    for (let k = 0; k < maxDashes; k++) {
      const v = k * 4;
      idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], k * 6);
    }
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setIndex(new BufferAttribute(idx, 1));
  });

  const reduced = prefersReducedMotion();
  return {
    update(timeSec: number) {
      if (!mesh.visible || total <= 0) return;
      const period = DASH + GAP;
      const offset = reduced ? 0 : (timeSec * 0.9) % period;
      let n = 0;
      for (let k = -1; k < maxDashes; k++) {
        const s0 = Math.max(0, k * period + offset);
        const s1 = Math.min(total, k * period + offset + DASH);
        if (s1 - s0 < 0.02 || n >= maxDashes) continue;
        const a = sampleAt(pts, cum, s0);
        const b = sampleAt(pts, cum, s1);
        const dx = b.p[0] - a.p[0];
        const dz = b.p[1] - a.p[1];
        const len = Math.hypot(dx, dz) || 1;
        const nx = (-dz / len) * (WIDTH / 2);
        const nz = (dx / len) * (WIDTH / 2);
        pos.set(
          [
            a.p[0] - nx,
            Y,
            a.p[1] - nz,
            a.p[0] + nx,
            Y,
            a.p[1] + nz,
            b.p[0] - nx,
            Y,
            b.p[1] - nz,
            b.p[0] + nx,
            Y,
            b.p[1] + nz,
          ],
          n * 12,
        );
        n++;
      }
      geo.setDrawRange(0, n * 6);
      (geo.getAttribute('position') as BufferAttribute).needsUpdate = true;
    },
    dispose() {
      stop();
      group.remove(mesh);
      geo.dispose();
    },
  };
}
