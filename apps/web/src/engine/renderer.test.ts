import { describe, expect, it } from 'vitest';
import { parseForceWebGL } from './renderer';

describe('parseForceWebGL', () => {
  it('detects the flag', () => {
    expect(parseForceWebGL('?forceWebGL=1')).toBe(true);
    expect(parseForceWebGL('?debug=1')).toBe(false);
    expect(parseForceWebGL('')).toBe(false);
  });
});
