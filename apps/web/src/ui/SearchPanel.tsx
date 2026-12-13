import { useMemo, useState } from 'preact/hooks';
import { formatPrice } from '../data/format';
import { products } from '../data/store';
import { lang, t } from '../i18n';
import { searchProducts } from '../search/fuzzy';
import { openProductCard } from '../state/ui';
import { Modal } from './Modal';

export function SearchPanel() {
  const [q, setQ] = useState('');
  const results = useMemo(() => searchProducts(q, products.value), [q, products.value]);
  return (
    <Modal title={t('search.title')} testId="search-panel">
      <label class="field">
        <span class="label">{t('search.label')}</span>
        <input
          type="search"
          data-autofocus
          autocomplete="off"
          autocapitalize="off"
          spellcheck={false}
          placeholder={t('search.hint')}
          value={q}
          onInput={(e) => setQ((e.target as HTMLInputElement).value)}
        />
      </label>
      {q.trim() && (
        <p class="muted" role="status">
          {results.length ? t('search.results', { n: results.length }) : t('search.empty')}
        </p>
      )}
      <ul class="list">
        {results.map((p) => (
          <li key={p.id}>
            <button class="list-item" type="button" onClick={() => openProductCard(p.id)}>
              <span>{p.name[lang.value]}</span>
              <span class="price-sm">{formatPrice(p.price, lang.value)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
