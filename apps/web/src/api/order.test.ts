import { describe, expect, it } from 'vitest';
import { formatPhone, isValidPhone } from './order';

describe('phone mask', () => {
  it('formats progressively', () => {
    expect(formatPhone('')).toBe('');
    expect(formatPhone('9')).toBe('+998 9');
    expect(formatPhone('901234567')).toBe('+998 90 123 45 67');
    expect(formatPhone('+998901234567')).toBe('+998 90 123 45 67');
    expect(formatPhone('+998 90 123 45 6789')).toBe('+998 90 123 45 67');
  });
  it('validates', () => {
    expect(isValidPhone('+998 90 123 45 67')).toBe(true);
    expect(isValidPhone('+998 90 123')).toBe(false);
    expect(isValidPhone('12345')).toBe(false);
  });
});
