export const WALK_SPEED = 1.6;
export const SPRINT_SPEED = 2.8;

/** Frame-rate independent approach of velocity to the wished velocity (smooth start and stop). */
export function stepVelocity(
  v: [number, number],
  wish: [number, number],
  dt: number,
): [number, number] {
  const moving = wish[0] !== 0 || wish[1] !== 0;
  const k = moving ? 9 : 12;
  const f = 1 - Math.exp(-k * dt);
  const nx = v[0] + (wish[0] - v[0]) * f;
  const nz = v[1] + (wish[1] - v[1]) * f;
  // snap tiny residual velocity to zero so the player really stops
  return !moving && Math.hypot(nx, nz) < 0.01 ? [0, 0] : [nx, nz];
}

/**
 * World-space wished velocity. fwd/strafe in -1..1 (fwd +1 = forward, strafe +1 = right), yaw in
 * radians (0 looks toward -Z). Diagonals are normalised; joystick magnitude below 1 gives slower walking.
 */
export function wishVelocity(
  fwd: number,
  strafe: number,
  yaw: number,
  sprint: boolean,
): [number, number] {
  const m = Math.hypot(fwd, strafe);
  if (m < 0.001) return [0, 0];
  const s = Math.min(1, m) / m;
  const f = fwd * s;
  const r = strafe * s;
  const speed = sprint ? SPRINT_SPEED : WALK_SPEED;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return [(-sin * f + cos * r) * speed, (-cos * f - sin * r) * speed];
}
