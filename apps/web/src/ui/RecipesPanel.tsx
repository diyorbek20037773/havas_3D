import { useState } from 'preact/hooks';
import { formatDate, formatPrice } from '../data/format';
import { productById, promos, recipes } from '../data/store';
import type { Recipe } from '../data/types';
import { lang, t } from '../i18n';
import { addMany, MAX_QTY } from '../state/cart';
import { highlightProducts, openProductCard } from '../state/ui';
import { Modal } from './Modal';
import { Stepper } from './Stepper';

export function scaledItems(r: Recipe, portions: number): { productId: string; qty: number }[] {
  return r.items.map((i) => ({
    productId: i.productId,
    qty: Math.min(MAX_QTY, Math.max(1, Math.ceil((i.qty * portions) / r.servings))),
  }));
}

function RecipeCard({ recipe }: { recipe: Recipe }) {
  const [portions, setPortions] = useState(recipe.servings);
  const [added, setAdded] = useState(false);
  const items = scaledItems(recipe, portions);
  const ids = items.map((i) => i.productId);
  return (
    <article class="recipe" data-testid={`recipe-${recipe.id}`}>
      <h3>{recipe.name[lang.value]}</h3>
      <div class="row">
        <span>{t('recipes.portions')}</span>
        <Stepper
          value={portions}
          min={1}
          max={20}
          onChange={(n) => {
            setPortions(n);
            setAdded(false);
          }}
          label={t('recipes.portions')}
          decLabel={t('recipes.portionsDec')}
          incLabel={t('recipes.portionsInc')}
        />
      </div>
      <ul class="plain">
        {items.map((i) => {
          const p = productById.value.get(i.productId);
          return (
            <li key={i.productId}>
              {p ? p.name[lang.value] : i.productId} × {i.qty}
            </li>
          );
        })}
      </ul>
      {recipe.missing && recipe.missing.length > 0 && (
        <p class="muted small">
          {t('recipes.missing', { list: recipe.missing.map((m) => m[lang.value]).join(', ') })}
        </p>
      )}
      <div class="actions">
        <button class="btn" type="button" onClick={() => highlightProducts(ids)}>
          {t('recipes.show')}
        </button>
        <button
          class="btn primary"
          type="button"
          onClick={() => {
            addMany(items);
            highlightProducts(ids);
            setAdded(true);
          }}
        >
          {t('recipes.addAll')}
        </button>
      </div>
      {added && (
        <p class="ok" role="status">
          {t('recipes.added')}
        </p>
      )}
    </article>
  );
}

export function RecipesPanel() {
  const [tab, setTab] = useState<'recipes' | 'promos'>('recipes');
  const today = new Date().toISOString().slice(0, 10);
  const active = promos.value.filter((p) => p.endsAt >= today);
  return (
    <Modal title={t('recipes.title')} testId="recipes-panel">
      <div class="tabs" role="tablist">
        {(['recipes', 'promos'] as const).map((k) => (
          <button
            key={k}
            class="btn tab"
            type="button"
            role="tab"
            aria-selected={tab === k}
            data-autofocus={k === 'recipes' ? true : undefined}
            onClick={() => setTab(k)}
          >
            {t(k === 'recipes' ? 'recipes.tabRecipes' : 'recipes.tabPromos')}
          </button>
        ))}
      </div>
      {tab === 'recipes' ? (
        recipes.value.map((r) => <RecipeCard key={r.id} recipe={r} />)
      ) : active.length === 0 ? (
        <p class="muted">{t('recipes.promoEmpty')}</p>
      ) : (
        <ul class="list">
          {active.map((p) => {
            const prod = productById.value.get(p.productId);
            if (!prod) return null;
            return (
              <li key={p.id} class="promo">
                <div>
                  <strong>{prod.name[lang.value]}</strong>
                  <div>
                    <s class="muted">{formatPrice(p.oldPrice, lang.value)}</s>{' '}
                    <span class="price-sm promo-new">{formatPrice(p.newPrice, lang.value)}</span>
                  </div>
                  <span class="muted small">
                    {t('recipes.promoUntil', { date: formatDate(p.endsAt) })}
                  </span>
                </div>
                <button class="btn" type="button" onClick={() => openProductCard(prod.id)}>
                  {t('recipes.promoOpen')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
