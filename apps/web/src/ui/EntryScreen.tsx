import { useState } from 'preact/hooks';
import { lang, t, type Lang } from '../i18n';
import { entered, storeProgress, storeReady } from '../state/ui';

const LANGS: { code: Lang; label: string }[] = [
  { code: 'uz', label: "O'zbekcha" },
  { code: 'ru', label: 'Русский' },
];

export function EntryScreen() {
  const [leaving, setLeaving] = useState(false);
  if (entered.value) return null;

  const enter = (): void => {
    setLeaving(true);
    window.setTimeout(() => {
      entered.value = true;
    }, 450);
  };

  return (
    <div class={`entry${leaving ? ' leaving' : ''}`} data-testid="entry-screen">
      <img class="entry-logo" src="/brand/havas-logo.svg" alt="HAVAS" width="200" height="246" />
      <p class="entry-tagline">{t('entry.tagline')}</p>
      <div class="seg" role="group" aria-label={t('entry.language')}>
        {LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            class="btn seg-btn"
            aria-pressed={lang.value === l.code}
            onClick={() => (lang.value = l.code)}
          >
            {l.label}
          </button>
        ))}
      </div>
      {storeReady.value ? (
        <button class="btn primary big" type="button" data-testid="enter" onClick={enter} autofocus>
          {t('entry.enter')}
        </button>
      ) : (
        <div
          class="loadbar"
          role="progressbar"
          aria-label={t('loading')}
          data-testid="entry-loading"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(storeProgress.value * 100)}
        >
          <div class="loadbar-fill" style={{ '--p': storeProgress.value }} />
          <span class="loadbar-text">{t('loading')}</span>
        </div>
      )}
    </div>
  );
}
