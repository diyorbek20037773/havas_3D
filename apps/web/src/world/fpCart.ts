/**
 * First-person shopping cart: a real-scale wire cart (chrome frame, wire-mesh basket, Havas-green
 * handle with a yellow grip band) pushed in front of the player. It follows the player's position and
 * heading (not the look pitch), with a little lag like a pushed cart, and slides back towards the player
 * when a shelf or wall is closer than its length (it never pushes through fixtures). Lit by the store
 * environment like the products; a soft contact shadow sits under it (CLAUDE.md section 2, rule 5).
 *
 * Toggle: `setFpCart(v)` / `toggleFpCart()` (the frontend binds T), state in `fpCartVisible`.
 * `?cart=0` starts with the cart hidden. Debug: `window.__havasCart`.
 */
import { signal } from '@preact/signals';
import {
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Vector3,
  type Camera,
  type Object3D,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { brand } from '../config/brand';
import { onFrame } from '../engine/frame';
import { isBlockedAt } from '../nav/grid';
import { navWorld } from '../nav/world';

export const fpCartVisible = signal(new URLSearchParams(location.search).get('cart') !== '0');
export const setFpCart = (v: boolean): void => {
  fpCartVisible.value = v;
};
export const toggleFpCart = (): void => setFpCart(!fpCartVisible.value);

// cart dimensions (m): 100 l supermarket cart
const L_TOP = 0.86; // basket length at the rim
const L_BOT = 0.66;
const W_TOP = 0.52;
const W_BOT = 0.42;
const RIM_Y = 0.97;
const BASE_Y = 0.5;
const HANDLE_Y = 1.03;
/** Handle distance in front of the eye when nothing is in the way. */
const REACH = 0.55;
/** View-model lift at level gaze: the handle and its Havas grip sit at the bottom of the frame (a
 *  physical 1.03 m handle at arm's length is below a 65-70 deg view). Looking down (pitch below about
 *  -30 deg) the cart settles onto the floor and its castors and shadow come into view. */
const LIFT = 0.27;
const CLEAR = 0.06;

const UP = new Vector3(0, 1, 0);

/** Cylinder from a to b (radius r) as a non-indexed-compatible geometry. */
function rod(a: Vector3, b: Vector3, r: number, seg = 6): BufferGeometry {
  const d = b.clone().sub(a);
  const len = d.length();
  const g = new CylinderGeometry(r, r, len, seg, 1, true);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** Square wire-mesh alpha (white wires on transparent), 40 mm cells, 4 mm wire. */
function meshTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, 128, 128);
  x.fillStyle = '#fff';
  for (let i = 0; i < 4; i++) {
    x.fillRect(i * 32, 0, 4, 128);
    x.fillRect(0, i * 32, 128, 4);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Corner of the tapered basket: u = -1|1 (left/right), v = 0 rear | 1 front, top or bottom. */
function corner(u: number, v: number, top: boolean): Vector3 {
  const w = (top ? W_TOP : W_BOT) / 2;
  // the rear wall is vertical-ish, the front leans out (nesting carts)
  const z = top ? -v * L_TOP : -0.06 - v * L_BOT;
  return new Vector3(u * w, top ? RIM_Y : BASE_Y, z);
}

function buildCart(): Group {
  const g = new Group();
  g.name = 'fp-cart';
  const chrome = new MeshStandardMaterial({ color: 0xc9cbce, metalness: 1, roughness: 0.28 });
  const wires = new MeshStandardMaterial({
    color: 0xc4c6c9,
    metalness: 1,
    roughness: 0.32,
    alphaMap: meshTexture(),
    alphaTest: 0.5,
    side: DoubleSide,
  });
  const handleMat = new MeshStandardMaterial({ color: brand.green, roughness: 0.42, metalness: 0 });
  const gripMat = new MeshStandardMaterial({ color: brand.yellow, roughness: 0.5, metalness: 0 });
  const rubber = new MeshStandardMaterial({ color: 0x202122, roughness: 0.75, metalness: 0 });

  // frame rods: rim, base, verticals, chassis, handle uprights
  const rods: BufferGeometry[] = [];
  const P = (u: number, v: number, t: boolean): Vector3 => corner(u, v, t);
  for (const t of [true, false]) {
    rods.push(rod(P(-1, 0, t), P(1, 0, t), t ? 0.007 : 0.005));
    rods.push(rod(P(-1, 1, t), P(1, 1, t), t ? 0.007 : 0.005));
    rods.push(rod(P(-1, 0, t), P(-1, 1, t), t ? 0.007 : 0.005));
    rods.push(rod(P(1, 0, t), P(1, 1, t), t ? 0.007 : 0.005));
  }
  for (const u of [-1, 1]) for (const v of [0, 1]) rods.push(rod(P(u, v, false), P(u, v, true), 0.006));
  // chassis: two side rails from under the handle to the front castors, a lower tray
  for (const u of [-1, 1]) {
    const rear = new Vector3(u * 0.22, 0.12, 0.05);
    const front = new Vector3(u * 0.2, 0.12, -0.78);
    rods.push(rod(rear, front, 0.011, 8));
    rods.push(rod(rear, new Vector3(u * 0.25, HANDLE_Y, 0.06), 0.011, 8)); // handle upright
    rods.push(rod(new Vector3(u * 0.2, 0.12, -0.7), P(u, 1, false), 0.008));
  }
  rods.push(rod(new Vector3(-0.22, 0.12, 0.05), new Vector3(0.22, 0.12, 0.05), 0.01, 8));
  rods.push(rod(new Vector3(-0.2, 0.12, -0.78), new Vector3(0.2, 0.12, -0.78), 0.01, 8));
  for (let i = 0; i <= 5; i++) {
    const z = 0.02 - i * 0.15;
    rods.push(rod(new Vector3(-0.2, 0.15, z), new Vector3(0.2, 0.15, z), 0.003));
  }
  g.add(new Mesh(mergeGeometries(rods), chrome));

  // wire-mesh walls and floor (alpha-tested planes; 40 mm grid)
  const panels: BufferGeometry[] = [];
  const quad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3): void => {
    const p = new PlaneGeometry(1, 1);
    const pos = p.getAttribute('position');
    // plane verts: (-.5,.5) (.5,.5) (-.5,-.5) (.5,-.5) -> a b d c
    const pts = [a, b, d, c];
    pts.forEach((q, i) => pos.setXYZ(i, q.x, q.y, q.z));
    const uv = p.getAttribute('uv');
    const lu = a.distanceTo(b) / 0.04 / 4;
    const lv = a.distanceTo(d) / 0.04 / 4;
    for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * lu, uv.getY(i) * lv);
    p.computeVertexNormals();
    panels.push(p);
  };
  quad(P(-1, 0, true), P(1, 0, true), P(1, 0, false), P(-1, 0, false)); // rear
  quad(P(1, 1, true), P(-1, 1, true), P(-1, 1, false), P(1, 1, false)); // front
  quad(P(-1, 1, true), P(-1, 0, true), P(-1, 0, false), P(-1, 1, false)); // left
  quad(P(1, 0, true), P(1, 1, true), P(1, 1, false), P(1, 0, false)); // right
  quad(P(-1, 0, false), P(1, 0, false), P(1, 1, false), P(-1, 1, false)); // floor
  g.add(new Mesh(mergeGeometries(panels), wires));

  // handle: green plastic cover over the bar, yellow grip band in the middle (Havas colours)
  const bar = rod(new Vector3(-0.27, HANDLE_Y, 0.07), new Vector3(0.27, HANDLE_Y, 0.07), 0.017, 14);
  g.add(new Mesh(bar, handleMat));
  g.add(new Mesh(rod(new Vector3(-0.09, HANDLE_Y, 0.07), new Vector3(0.09, HANDLE_Y, 0.07), 0.0185, 14), gripMat));

  // castors
  const wheels: BufferGeometry[] = [];
  for (const [x, z] of [
    [-0.21, 0.03],
    [0.21, 0.03],
    [-0.19, -0.76],
    [0.19, -0.76],
  ] as const) {
    const w = new CylinderGeometry(0.055, 0.055, 0.028, 14);
    w.rotateZ(Math.PI / 2);
    w.translate(x, 0.055, z);
    wheels.push(w);
    wheels.push(rod(new Vector3(x, 0.11, z), new Vector3(x, 0.125, z), 0.012, 6));
  }
  g.add(new Mesh(mergeGeometries(wheels), rubber));

  // soft contact shadow on the floor (multiplied darkening, no depth write)
  const sc = document.createElement('canvas');
  sc.width = sc.height = 64;
  const sx = sc.getContext('2d')!;
  const grad = sx.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  sx.fillStyle = grad;
  sx.fillRect(0, 0, 64, 64);
  const shadow = new Mesh(
    new PlaneGeometry(0.75, 1.15),
    new MeshBasicMaterial({ map: new CanvasTexture(sc), transparent: true, depthWrite: false, color: 0x000000 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.004, -0.38);
  shadow.renderOrder = 1;
  shadow.name = 'cart-shadow';
  g.add(shadow);
  g.traverse((o) => (o.frustumCulled = false));
  return g;
}

/** Adds the cart to the scene; it then tracks the camera every frame. Returns a disposer. */
export function attachFpCart(scene: Object3D, camera: Camera): () => void {
  const cart = buildCart();
  scene.add(cart);
  const shadow = cart.getObjectByName('cart-shadow')!;
  const cam = new Vector3();
  const dir = new Vector3();
  let yaw: number | null = null;
  let reach = REACH;
  const off = onFrame((dt) => {
    cart.visible = fpCartVisible.value;
    if (!cart.visible) return;
    camera.getWorldPosition(cam);
    camera.getWorldDirection(dir);
    const target = Math.atan2(-dir.x, -dir.z);
    if (yaw === null) yaw = target;
    // pushed-cart lag: the heading follows the view with a short time constant
    let d = target - yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    yaw += d * Math.min(1, dt * 10);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    // free distance ahead (collision grid): the cart's nose stops short of fixtures
    let free = REACH + L_TOP + 0.05;
    const g = navWorld.value?.grid;
    if (g)
      for (let s = 0.2; s <= REACH + L_TOP + 0.05; s += 0.05) {
        const px = cam.x + fx * s;
        const pz = cam.z + fz * s;
        if (isBlockedAt(g, px, pz) || isBlockedAt(g, px - fz * 0.24, pz + fx * 0.24) || isBlockedAt(g, px + fz * 0.24, pz - fx * 0.24)) {
          free = s;
          break;
        }
      }
    const want = Math.min(REACH, free - L_TOP - CLEAR);
    reach += (want - reach) * Math.min(1, dt * 8);
    // too close to a fixture: the cart would sit in the camera -> hide it until there is room
    cart.visible = reach > 0.12;
    const pitch = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    const t = Math.max(0, Math.min(1, (pitch + 0.55) / 0.5));
    cart.position.set(cam.x + fx * reach, LIFT * t * t * (3 - 2 * t), cam.z + fz * reach);
    // the contact shadow stays on the floor (and only shows once the cart has settled onto it)
    shadow.position.y = 0.004 - cart.position.y;
    shadow.visible = cart.position.y < 0.03;
    cart.rotation.set(0, yaw, 0);
  });
  if (new URLSearchParams(location.search).has('debug'))
    (window as unknown as { __havasCart?: unknown }).__havasCart = { set: setFpCart, toggle: toggleFpCart, group: cart };
  return () => {
    off();
    scene.remove(cart);
  };
}
