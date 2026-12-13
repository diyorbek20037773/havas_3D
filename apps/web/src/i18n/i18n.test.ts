import { describe, expect, it } from 'vitest';
import { lang, t, translate } from './index';

describe('i18n', () => {
  it('defaults to uz and switches to ru', () => {
    expect(t('demoPrices')).toBe('Demo narxlar');
    lang.value = 'ru';
    expect(t('demoPrices')).toBe('Демо-цены');
    lang.value = 'uz';
  });
  it('falls back to the key for unknown paths', () => {
    expect(translate('uz', 'no.such.key')).toBe('no.such.key');
  });
});
