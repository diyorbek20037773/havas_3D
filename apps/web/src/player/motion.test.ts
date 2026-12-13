import { describe, expect, it } from 'vitest';
import { SPRINT_SPEED, WALK_SPEED, stepVelocity, wishVelocity } from './motion';

describe('motion', () => {
  it('forward at yaw 0 goes toward -Z, right toward +X', () => {
    const f = wishVelocity(1, 0, 0, false);
    expect(f[0]).toBeCloseTo(0);
    expect(f[1]).toBeCloseTo(-WALK_SPEED);
    expect(wishVelocity(0, 1, 0, false)[0]).toBeCloseTo(WALK_SPEED);
  });
  it('diagonals are not faster; sprint is faster', () => {
    const d = wishVelocity(1, 1, 0.7, false);
    expect(Math.hypot(...d)).toBeCloseTo(WALK_SPEED);
    expect(Math.hypot(...wishVelocity(1, 0, 0, true))).toBeCloseTo(SPRINT_SPEED);
  });
  it('accelerates smoothly and stops', () => {
    let v: [number, number] = [0, 0];
    v = stepVelocity(v, [0, -1.6], 1 / 60);
    expect(Math.abs(v[1])).toBeGreaterThan(0);
    expect(Math.abs(v[1])).toBeLessThan(1.6 * 0.3);
    for (let i = 0; i < 60; i++) v = stepVelocity(v, [0, -1.6], 1 / 60);
    expect(v[1]).toBeCloseTo(-1.6, 1);
    for (let i = 0; i < 120; i++) v = stepVelocity(v, [0, 0], 1 / 60);
    expect(v).toEqual([0, 0]);
  });
});
