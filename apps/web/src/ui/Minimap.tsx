import { useEffect, useRef } from 'preact/hooks';
import { brand, departmentColors, neutral } from '../config/brand';
import { lang, t } from '../i18n';
import { departmentAt, makeView } from '../nav/mapmath';
import { footprints } from '../nav/grid';
import { departmentOf, navPath, teleportToDepartment } from '../nav/navigator';
import { navWorld, pose, type NavWorld } from '../nav/world';
import type { Pt } from '../nav/layout';
import { closePanel, highlightedIds, openPanel } from '../state/ui';
import { Modal } from './Modal';

interface DrawOpts {
  full: boolean;
}

function markerPoints(w: NavWorld, ids: string[]): Pt[] {
  const out: Pt[] = [];
  ids.forEach((id, i) => {
    const exact = w.productAnchors.get(id);
    if (exact) return void out.push(exact.pos);
    const dep = departmentOf(id);
    const list = w.anchors.filter((a) => a.department === dep);
    const a = list[i % (list.length || 1)];
    if (a) out.push([a.pos[0] + a.face[0] * 0.9, a.pos[1] + a.face[1] * 0.9]);
  });
  return out;
}

function draw(canvas: HTMLCanvasElement, w: NavWorld, { full }: DrawOpts): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const { hall } = w.layout;
  const view = makeView(hall.width, hall.depth, W, H, full ? 14 : 5);
  const u = full ? 1 : 0.55; // line / marker scale
  const hi = new Set(highlightedIds.value.map((id) => departmentOf(id)));

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = neutral.grey100;
  const [x0, y0] = view.toPx(-hall.width / 2, -hall.depth / 2);
  ctx.fillRect(x0, y0, hall.width * view.scale, hall.depth * view.scale);
  ctx.strokeStyle = neutral.grey700;
  ctx.lineWidth = 2 * u;
  ctx.strokeRect(x0, y0, hall.width * view.scale, hall.depth * view.scale);

  for (const r of footprints(w.layout)) {
    const [px, py] = view.toPx(r.x0, r.z0);
    const rw = (r.x1 - r.x0) * view.scale;
    const rh = (r.z1 - r.z0) * view.scale;
    ctx.fillStyle =
      r.department && hi.has(r.department)
        ? brand.yellow
        : r.department
          ? (departmentColors[r.department] ?? neutral.grey300)
          : neutral.grey500;
    ctx.fillRect(px, py, rw, rh);
  }

  if (full) {
    ctx.fillStyle = neutral.grey900;
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const z of w.zones) {
      const [px, py] = view.toPx(z.center[0], z.center[1]);
      const name = t(`dept.${z.department}`);
      const tw = ctx.measureText(name).width + 10;
      ctx.fillStyle = 'rgb(255 255 255 / 0.85)';
      ctx.fillRect(px - tw / 2, py - 11, tw, 22);
      ctx.fillStyle = neutral.grey900;
      ctx.fillText(name, px, py);
    }
  }

  const np = navPath.value;
  if (np) {
    ctx.strokeStyle = brand.orange;
    ctx.lineWidth = 3.5 * u;
    ctx.setLineDash([8 * u, 6 * u]);
    ctx.beginPath();
    np.points.forEach((p, i) => {
      const [px, py] = view.toPx(p[0], p[1]);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const p of markerPoints(w, highlightedIds.value)) {
    const [px, py] = view.toPx(p[0], p[1]);
    ctx.beginPath();
    ctx.arc(px, py, 6 * u, 0, Math.PI * 2);
    ctx.fillStyle = brand.yellow;
    ctx.fill();
    ctx.lineWidth = 2 * u;
    ctx.strokeStyle = neutral.grey900;
    ctx.stroke();
  }

  // player: triangle pointing along the heading (forward = -sin(yaw), -cos(yaw) in x, z)
  const ps = pose.value;
  const [px, py] = view.toPx(ps.x, ps.z);
  const ang = Math.atan2(-Math.cos(ps.yaw), -Math.sin(ps.yaw));
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  const s = (full ? 11 : 7) * (full ? 1 : 1);
  ctx.beginPath();
  ctx.moveTo(s * 1.3, 0);
  ctx.lineTo(-s, s * 0.8);
  ctx.lineTo(-s * 0.5, 0);
  ctx.lineTo(-s, -s * 0.8);
  ctx.closePath();
  ctx.fillStyle = brand.green;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}

const ROUND_RADIUS_M = 9; // metres from the player to the rim

/** Circular minimap centred on the player (north up) with department colour blocks. */
function drawRound(canvas: HTMLCanvasElement, w: NavWorld): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const S = canvas.width;
  const scale = S / (2 * ROUND_RADIUS_M);
  const ps = pose.value;
  const toPx = (x: number, z: number): [number, number] => [
    (x - ps.x) * scale + S / 2,
    (z - ps.z) * scale + S / 2,
  ];
  const { hall } = w.layout;
  const hi = new Set(highlightedIds.value.map((id) => departmentOf(id)));

  ctx.clearRect(0, 0, S, S);
  ctx.save();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = neutral.grey700;
  ctx.fillRect(0, 0, S, S);
  const [x0, y0] = toPx(-hall.width / 2, -hall.depth / 2);
  ctx.fillStyle = neutral.grey100;
  ctx.fillRect(x0, y0, hall.width * scale, hall.depth * scale);

  for (const r of footprints(w.layout)) {
    const [px, py] = toPx(r.x0, r.z0);
    ctx.fillStyle =
      r.department && hi.has(r.department)
        ? brand.yellow
        : r.department
          ? (departmentColors[r.department] ?? neutral.grey300)
          : neutral.grey500;
    ctx.fillRect(px, py, (r.x1 - r.x0) * scale, (r.z1 - r.z0) * scale);
  }

  const np = navPath.value;
  if (np) {
    ctx.strokeStyle = brand.orange;
    ctx.lineWidth = 5;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    np.points.forEach((p, i) => {
      const [px, py] = toPx(p[0], p[1]);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const p of markerPoints(w, highlightedIds.value)) {
    const [px, py] = toPx(p[0], p[1]);
    ctx.beginPath();
    ctx.arc(px, py, 7, 0, Math.PI * 2);
    ctx.fillStyle = brand.yellow;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = neutral.grey900;
    ctx.stroke();
  }

  // player arrow at the centre, pointing along the heading
  const ang = Math.atan2(-Math.cos(ps.yaw), -Math.sin(ps.yaw));
  ctx.translate(S / 2, S / 2);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(15, 0);
  ctx.lineTo(-10, 10);
  ctx.lineTo(-5, 0);
  ctx.lineTo(-10, -10);
  ctx.closePath();
  ctx.fillStyle = brand.green;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}

/** Small corner map; opens the full-screen map. */
export function MiniMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = navWorld.value;
  // reading these here re-renders (and so redraws) when they change
  void pose.value;
  void navPath.value;
  void highlightedIds.value;
  void lang.value;
  useEffect(() => {
    if (w && ref.current) drawRound(ref.current, w);
  });
  return (
    <button
      class="minimap"
      type="button"
      data-testid="minimap"
      aria-label={t('map.open')}
      onClick={() => openPanel('map')}
    >
      <canvas ref={ref} width={224} height={224} />
      <span class="chip">M</span>
    </button>
  );
}

/** Full-screen map: tap a department to teleport there. */
export function MapPanel() {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = navWorld.value;
  void pose.value;
  void navPath.value;
  void highlightedIds.value;
  void lang.value;
  useEffect(() => {
    if (w && ref.current) draw(ref.current, w, { full: true });
  });
  const go = (id: string): void => {
    closePanel();
    void teleportToDepartment(id);
  };
  const onTap = (e: MouseEvent): void => {
    const c = ref.current;
    if (!c || !w) return;
    const r = c.getBoundingClientRect();
    const view = makeView(w.layout.hall.width, w.layout.hall.depth, c.width, c.height, 14);
    const [x, z] = view.toWorld(
      ((e.clientX - r.left) / r.width) * c.width,
      ((e.clientY - r.top) / r.height) * c.height,
    );
    const dep = departmentAt(w, x, z);
    if (dep) go(dep);
  };
  return (
    <Modal title={t('map.title')} testId="map-panel">
      <canvas
        ref={ref}
        class="map-full"
        width={960}
        height={660}
        role="img"
        aria-label={t('map.canvas')}
        data-testid="map-canvas"
        onClick={onTap}
      />
      <p class="muted small">
        {t('map.legendYou')} / {t('map.legendPath')} / {t('map.legendRecipe')}
      </p>
      <h3 class="map-h">{t('map.departments')}</h3>
      <ul class="dept-list">
        {(w?.layout.departments ?? []).map((d) => (
          <li key={d.id}>
            <button
              class="btn"
              type="button"
              data-testid={`dept-${d.id}`}
              aria-label={t('map.jump', { name: d.name[lang.value] })}
              onClick={() => go(d.id)}
            >
              {d.name[lang.value]}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
