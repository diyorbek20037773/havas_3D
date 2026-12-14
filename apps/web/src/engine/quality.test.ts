import { describe, expect, it } from 'vitest';
import { parseQuality, pickTier, TIERS } from './quality';

describe('quality tiers', () => {
  it('parses ?quality=', () => {
    expect(parseQuality('?quality=low')).toBe('low');
    expect(parseQuality('?debug=1&quality=high')).toBe('high');
    expect(parseQuality('?quality=ultra')).toBeNull();
    expect(parseQuality('')).toBeNull();
  });

  it('steps down one tier at a time and never upgrades', () => {
    expect(pickTier('high', 60)).toBe('high');
    expect(pickTier('high', 30)).toBe('medium');
    expect(pickTier('high', 10)).toBe('medium');
    expect(pickTier('medium', 40)).toBe('medium');
    expect(pickTier('medium', 20)).toBe('low');
    expect(pickTier('low', 120)).toBe('low');
  });

  it('matches the CLAUDE.md §9 table', () => {
    expect(TIERS.low.pixelRatio(3)).toBe(1);
    expect(TIERS.medium.pixelRatio(3)).toBe(1.5);
    expect(TIERS.high.pixelRatio(3)).toBe(2);
    expect(TIERS.low.ssr).toBe(false);
    expect(TIERS.low.aa).toBe('fxaa');
    expect(TIERS.medium.aa).toBe('smaa');
    expect(TIERS.high.aa).toBe('traa');
    expect(TIERS.high.ao).toBe(true);
    expect(TIERS.low.density).toBe(0.7);
    expect(TIERS.medium.bloom && TIERS.high.bloom && !TIERS.low.bloom).toBe(true);
  });
});
