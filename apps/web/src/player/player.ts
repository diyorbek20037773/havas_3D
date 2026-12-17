import { Raycaster, Vector2, type PerspectiveCamera, type Scene } from 'three/webgpu';
import { clearPath, navPath } from '../nav/navigator';
import { createPathLine } from '../nav/pathLine';
import { bootNav, navWorld, playerState, pose } from '../nav/world';
import { isBlockedAt, moveWithSlide, worldToCell } from '../nav/grid';
import { entered, openProductCard, panel } from '../state/ui';
import { headBob, invertY, prefersReducedMotion, sensitivity } from '../state/settings';
import { MOVE_CODES, keys, readMove } from './input';
import { stepVelocity, wishVelocity, WALK_SPEED } from './motion';

export const EYE_HEIGHT = 1.65;
export const PICK_DISTANCE = 2.5;

/** Provided by the products code: returns the product id hit by the ray within maxDist, or null. */
export type PickProduct = (raycaster: Raycaster, maxDist: number) => string | null;

export interface PlayerOptions {
  camera: PerspectiveCamera;
  scene: Scene;
  domElement: HTMLElement;
  pickProduct?: PickProduct;
}

export interface Player {
  dispose(): void;
  setPickProduct(fn: PickProduct | undefined): void;
}

declare global {
  interface Window {
    __havasDebug?: Record<string, unknown>;
  }
}

const isTyping = (): boolean => {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
};

export function createPlayer(opts: PlayerOptions): Player {
  const { camera, scene, domElement } = opts;
  let pickProduct = opts.pickProduct;
  camera.rotation.order = 'YXZ';

  const active = (): boolean => entered.peek() && panel.peek() === null && !isTyping();
  const raycaster = new Raycaster();
  const ndc = new Vector2();
  const pathLine = createPathLine(scene);

  const pick = (clientX?: number, clientY?: number): boolean => {
    if (!pickProduct) return false;
    if (clientX === undefined || clientY === undefined) ndc.set(0, 0);
    else {
      const r = domElement.getBoundingClientRect();
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1));
    }
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
    const id = pickProduct(raycaster, PICK_DISTANCE);
    if (id) openProductCard(id);
    return id !== null;
  };

  // ---- keyboard ----
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (MOVE_CODES.has(e.code) && active()) {
      keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    } else if (e.code === 'KeyE' && active() && !e.repeat) {
      pick();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => void keys.delete(e.code);
  const onBlur = (): void => keys.clear();
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  // ---- pointer: drag to look (mouse and touch), pointer lock optional ----
  const locked = (): boolean => document.pointerLockElement === domElement;
  const lookBy = (dx: number, dy: number, perPx: number): void => {
    const k = perPx * sensitivity.peek();
    playerState.yaw -= dx * k;
    playerState.pitch = Math.max(
      -1.2,
      Math.min(1.2, playerState.pitch - dy * k * (invertY.peek() ? -1 : 1)),
    );
  };
  let drag: {
    id: number;
    x: number;
    y: number;
    sx: number;
    sy: number;
    t: number;
    moved: boolean;
  } | null = null;
  const onPointerDown = (e: PointerEvent): void => {
    if (!active() || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      sx: e.clientX,
      sy: e.clientY,
      t: performance.now(),
      moved: false,
    };
    domElement.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (!active()) return;
    if (locked() && e.pointerType === 'mouse') {
      lookBy(e.movementX, e.movementY, 0.0022);
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) drag.moved = true;
    lookBy(e.clientX - drag.x, e.clientY - drag.y, e.pointerType === 'mouse' ? 0.0025 : 0.0045);
    drag.x = e.clientX;
    drag.y = e.clientY;
  };
  const onPointerUp = (e: PointerEvent): void => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    drag = null;
    if (e.type === 'pointercancel' || d.moved || performance.now() - d.t > 450 || !active()) return;
    const hit = locked() ? pick() : pick(e.clientX, e.clientY);
    // A click on empty space optionally captures the mouse; never required.
    if (!hit && e.pointerType === 'mouse' && !locked()) {
      try {
        void (domElement.requestPointerLock() as unknown as Promise<void> | undefined)?.catch(
          () => undefined,
        );
      } catch {
        /* pointer lock unavailable */
      }
    }
  };
  domElement.style.touchAction = 'none';
  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', onPointerUp);
  domElement.addEventListener('pointercancel', onPointerUp);

  // ---- frame loop ----
  let raf = 0;
  let last = performance.now();
  let blockedFrames = 0;
  let frames = 0;
  let poseT = 0;
  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = navWorld.peek();
    if (!w) return;
    frames++;

    let v: [number, number] = [playerState.vx, playerState.vz];
    if (active()) {
      const m = readMove();
      v = stepVelocity(v, wishVelocity(m.fwd, m.strafe, playerState.yaw, m.sprint), dt);
    } else {
      v = stepVelocity(v, [0, 0], dt);
    }
    const [nx, nz] = moveWithSlide(w.grid, playerState.x, playerState.z, v[0] * dt, v[1] * dt);
    // velocity that hit a wall is dropped so the head bob and the stop feel right
    const moved = Math.hypot(nx - playerState.x, nz - playerState.z) / (dt || 1);
    playerState.x = nx;
    playerState.z = nz;
    playerState.vx = v[0];
    playerState.vz = v[1];
    const speed = Math.min(Math.hypot(v[0], v[1]), moved + 0.2);

    const bobOn = headBob.peek() && !prefersReducedMotion();
    playerState.bob += speed * dt * 4.2;
    const bob = bobOn ? Math.sin(playerState.bob) * 0.012 * Math.min(1, speed / WALK_SPEED) : 0;
    camera.position.set(playerState.x, EYE_HEIGHT + bob, playerState.z);
    camera.rotation.set(playerState.pitch, playerState.yaw, 0);

    if (isBlockedAt(w.grid, playerState.x, playerState.z)) blockedFrames++;

    poseT += dt;
    if (poseT >= 0.1) {
      poseT = 0;
      pose.value = { x: playerState.x, z: playerState.z, yaw: playerState.yaw };
      const np = navPath.peek();
      if (np && Math.hypot(np.target[0] - playerState.x, np.target[1] - playerState.z) < 0.9)
        clearPath();
    }
    pathLine.update(now / 1000);
  };
  void bootNav().then(() => {
    last = performance.now();
    raf = requestAnimationFrame(loop);
  });

  if (new URLSearchParams(location.search).get('debug') === '1') {
    window.__havasDebug = {
      get playerCell(): [number, number] | null {
        const w = navWorld.peek();
        return w ? worldToCell(w.grid, playerState.x, playerState.z) : null;
      },
      get pos(): [number, number] {
        return [playerState.x, playerState.z];
      },
      get yaw(): number {
        return playerState.yaw;
      },
      get blockedFrames(): number {
        return blockedFrames;
      },
      get frames(): number {
        return frames;
      },
      get pathLength(): number {
        return navPath.peek()?.length ?? 0;
      },
      isBlockedCell: (cx: number, cz: number): boolean => {
        const w = navWorld.peek();
        return !w || w.grid.blocked[cz * w.grid.cols + cx] === 1;
      },
      placeAt: (x: number, z: number, yaw: number, pitch: number): void => {
        Object.assign(playerState, { x, z, yaw, pitch, vx: 0, vz: 0 });
      },
      setYaw: (y: number): void => {
        playerState.yaw = y;
      },
    };
  }

  return {
    setPickProduct(fn) {
      pickProduct = fn;
    },
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('pointermove', onPointerMove);
      domElement.removeEventListener('pointerup', onPointerUp);
      domElement.removeEventListener('pointercancel', onPointerUp);
      pathLine.dispose();
    },
  };
}
