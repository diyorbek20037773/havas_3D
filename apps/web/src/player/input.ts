import { signal } from '@preact/signals';

/** Pressed physical keys (KeyboardEvent.code), so WASD works on the Russian layout too. */
export const keys = new Set<string>();
/** Virtual joystick, -1..1; y is forward. */
export const joystick = signal({ x: 0, y: 0 });
export const isTouchDevice = (): boolean =>
  typeof navigator !== 'undefined' &&
  (navigator.maxTouchPoints > 0 ||
    (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches));

const axis = (neg: string[], pos: string[]): number =>
  (pos.some((c) => keys.has(c)) ? 1 : 0) - (neg.some((c) => keys.has(c)) ? 1 : 0);

export function readMove(): { fwd: number; strafe: number; sprint: boolean } {
  const j = joystick.peek();
  const fwd = Math.max(-1, Math.min(1, axis(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']) + j.y));
  const strafe = Math.max(
    -1,
    Math.min(1, axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']) + j.x),
  );
  return { fwd, strafe, sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') };
}

export const MOVE_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
]);
