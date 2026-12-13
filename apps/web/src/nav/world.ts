import { signal } from '@preact/signals';
import { buildGrid, inflate, type Grid } from './grid';
import type { Pt, StoreLayout } from './layout';
import { layoutAnchors, layoutZones, yawOf, type Anchor, type Zone } from './targets';

export interface NavWorld {
  layout: StoreLayout;
  /** Real footprints: used for player collision. */
  grid: Grid;
  /** Footprints grown by the player radius: used for path planning. */
  plan: Grid;
  anchors: Anchor[];
  zones: Zone[];
  /** productId -> exact shelf anchor, when planogram.json and shelves.json exist. */
  productAnchors: Map<string, Anchor>;
}

export const navWorld = signal<NavWorld | null>(null);

/** Player state shared by the controller, navigator and minimap. Plain object: mutated every frame. */
export const playerState = { x: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, bob: 0 };
/** Throttled copy for the UI (about 10 Hz). */
export const pose = signal({ x: 0, z: 0, yaw: 0 });

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return (await res.json()) as unknown;
}

type Vec3 = [number, number, number];
const isVec3 = (v: unknown): v is Vec3 =>
  Array.isArray(v) && v.length >= 3 && v.every((n) => typeof n === 'number');

/** Lenient reader: planogram.json and shelves.json belong to other owners and may not exist yet. */
async function loadProductAnchors(): Promise<Map<string, Anchor>> {
  const out = new Map<string, Anchor>();
  try {
    const [planRaw, shelvesRaw] = await Promise.all([
      getJson('/data/planogram.json'),
      getJson('/data/shelves.json'),
    ]);
    const plan = Array.isArray(planRaw)
      ? planRaw
      : ((planRaw as { items?: unknown[] }).items ??
        (planRaw as { planogram?: unknown[] }).planogram ??
        []);
    const shelfList = Array.isArray(shelvesRaw)
      ? shelvesRaw
      : ((shelvesRaw as { shelves?: unknown }).shelves ?? shelvesRaw);
    const byId = new Map<string, Record<string, unknown>>();
    if (Array.isArray(shelfList)) {
      for (const s of shelfList as Record<string, unknown>[])
        if (typeof s.id === 'string') byId.set(s.id, s);
    } else if (shelfList && typeof shelfList === 'object') {
      for (const [id, s] of Object.entries(shelfList as Record<string, Record<string, unknown>>))
        byId.set(id, s);
    }
    for (const e of plan as { productId?: string; shelf?: string }[]) {
      const s = e.shelf ? byId.get(e.shelf) : undefined;
      if (!e.productId || !s || out.has(e.productId)) continue;
      if (!isVec3(s.origin) || !isVec3(s.normal)) continue;
      const n = Math.hypot(s.normal[0], s.normal[2]) || 1;
      const nx = s.normal[0] / n;
      const nz = s.normal[2] / n;
      out.set(e.productId, {
        department: '',
        pos: [s.origin[0] + nx * 0.95, s.origin[2] + nz * 0.95] as Pt,
        face: [-nx, -nz],
        shelf: e.shelf as string,
      });
    }
  } catch {
    /* not available yet: department level targets only */
  }
  return out;
}

export function setupWorld(
  layout: StoreLayout,
  productAnchors = new Map<string, Anchor>(),
): NavWorld {
  const grid = buildGrid(layout);
  return {
    layout,
    grid,
    plan: inflate(grid),
    anchors: layoutAnchors(layout),
    zones: layoutZones(layout),
    productAnchors,
  };
}

let booting: Promise<NavWorld> | null = null;

/** Loads the layout once, builds the grids and puts the player at the spawn. */
export function bootNav(): Promise<NavWorld> {
  booting ??= (async () => {
    const [layout, productAnchors] = await Promise.all([
      getJson('/data/store_layout.json') as Promise<StoreLayout>,
      loadProductAnchors(),
    ]);
    const w = setupWorld(layout, productAnchors);
    const [sx, , sz] = layout.spawn.pos;
    playerState.x = sx;
    playerState.z = sz;
    playerState.yaw = yawOf([layout.spawn.target[0] - sx, layout.spawn.target[2] - sz]);
    pose.value = { x: sx, z: sz, yaw: playerState.yaw };
    navWorld.value = w;
    return w;
  })();
  return booting;
}
