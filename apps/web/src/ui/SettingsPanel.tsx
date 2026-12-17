import { useState } from 'preact/hooks';
import { lang, t, type Lang } from '../i18n';
import { qualitySource, qualityTier, type Tier } from '../engine/quality';
import { gyroSupported, setGyro } from '../player/gyro';
import {
  gyro,
  headBob,
  invertY,
  music,
  prefersReducedMotion,
  sensitivity,
  volume,
} from '../state/settings';
import { closePanel } from '../state/ui';
import { Icon } from './Icon';
import { Modal } from './Modal';

const LANGS: { code: Lang; label: string }[] = [
  { code: 'uz', label: "O'zbekcha" },
  { code: 'ru', label: 'Русский' },
];
const TIER_KEYS: { tier: Tier; key: string }[] = [
  { tier: 'low', key: 'settings.qualityLow' },
  { tier: 'medium', key: 'settings.qualityMedium' },
  { tier: 'high', key: 'settings.qualityHigh' },
];

/** Controls table rows: key caps and the i18n key of the action. */
const CONTROLS: { keys: string[]; label: string }[] = [
  { keys: ['W', 'A', 'S', 'D'], label: 'controls.move' },
  { keys: ['Shift'], label: 'controls.sprint' },
  { keys: ['mouse'], label: 'controls.look' },
  { keys: ['E'], label: 'controls.pick' },
  { keys: ['R'], label: 'controls.putBack' },
  { keys: ['T'], label: 'controls.cart3d' },
  { keys: ['B'], label: 'controls.cart' },
  { keys: ['F'], label: 'controls.search' },
  { keys: ['M'], label: 'controls.map' },
  { keys: ['X'], label: 'controls.stopPath' },
  { keys: ['H'], label: 'controls.help' },
  { keys: ['L'], label: 'controls.lang' },
  { keys: ['Esc'], label: 'controls.close' },
];

function Switch(props: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label class="switch-row">
      <span>{props.label}</span>
      <input
        class="switch"
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange((e.target as HTMLInputElement).checked)}
      />
    </label>
  );
}

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  autofocus?: boolean;
  onChange: (v: number) => void;
}) {
  const pct = Math.round(props.value * 100);
  const fill = ((props.value - props.min) / (props.max - props.min)) * 100;
  return (
    <label class="slider-row">
      <span class="slider-head">
        <span>{props.label}</span>
        <output>{pct} %</output>
      </span>
      <input
        class="slider"
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        data-autofocus={props.autofocus ? true : undefined}
        value={props.value}
        style={{ '--fill': `${fill}%` }}
        onInput={(e) => props.onChange(Number((e.target as HTMLInputElement).value))}
      />
    </label>
  );
}

export function SettingsPanel() {
  const [gyroError, setGyroError] = useState(false);
  const setTier = (tier: Tier): void => {
    qualitySource.value = 'forced'; // the user's choice wins over the automatic one
    qualityTier.value = tier;
  };
  return (
    <Modal
      title={t('settings.title')}
      testId="settings-panel"
      className="modal-wide settings"
      footer={
        <>
          <p class="muted small foot-note">{t('settings.demoNote')}</p>
          <button class="btn cta" type="button" onClick={closePanel}>
            {t('settings.resume')}
            <Icon name="arrow" size={20} />
          </button>
        </>
      }
    >
      <div class="settings-cols">
        <div class="settings-col">
          <h3 class="sec-h" id="settings-lang">
            {t('settings.language')}
          </h3>
          <div class="seg dark" role="group" aria-labelledby="settings-lang">
            {LANGS.map((l) => (
              <button
                key={l.code}
                type="button"
                class="seg-btn"
                aria-pressed={lang.value === l.code}
                onClick={() => (lang.value = l.code)}
              >
                {l.label}
              </button>
            ))}
          </div>

          <h3 class="sec-h">{t('settings.sound')}</h3>
          <Slider
            label={t('settings.volume')}
            value={volume.value}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) => (volume.value = v)}
          />
          <Switch
            label={t('settings.music')}
            checked={music.value}
            onChange={(v) => (music.value = v)}
          />

          <h3 class="sec-h">{t('settings.lookMove')}</h3>
          <Slider
            label={t('settings.sensitivity')}
            value={sensitivity.value}
            min={0.3}
            max={2}
            step={0.1}
            autofocus
            onChange={(v) => (sensitivity.value = Number(v.toFixed(1)))}
          />
          <Switch
            label={t('settings.invertY')}
            checked={invertY.value}
            onChange={(v) => (invertY.value = v)}
          />
          <Switch
            label={t('settings.headBob')}
            checked={headBob.value && !prefersReducedMotion()}
            disabled={prefersReducedMotion()}
            onChange={(v) => (headBob.value = v)}
          />
          {gyroSupported() && (
            <Switch
              label={t('settings.gyro')}
              checked={gyro.value}
              onChange={(on) => void setGyro(on).then((ok) => setGyroError(on && !ok))}
            />
          )}
          {gyroError && (
            <p class="error banner" role="alert">
              {t('settings.gyroDenied')}
            </p>
          )}

          <h3 class="sec-h" id="settings-quality">
            {t('settings.quality')}
          </h3>
          <div class="seg light" role="group" aria-labelledby="settings-quality">
            {TIER_KEYS.map((q) => (
              <button
                key={q.tier}
                type="button"
                class="seg-btn"
                data-testid={`quality-${q.tier}`}
                aria-pressed={qualityTier.value === q.tier}
                onClick={() => setTier(q.tier)}
              >
                {t(q.key)}
              </button>
            ))}
          </div>
          <p class="muted small">{t('settings.qualityNote')}</p>
        </div>

        <div class="settings-col controls-col">
          <h3 class="sec-h">{t('settings.controls')}</h3>
          <table class="controls">
            <tbody>
              {CONTROLS.map((c) => (
                <tr key={c.label}>
                  <th scope="row">
                    {c.keys.map((k) =>
                      k === 'mouse' ? (
                        <span key={k} class="keycap mouse" aria-label={t('controls.mouse')}>
                          <Icon name="mouse" size={18} />
                        </span>
                      ) : (
                        <kbd key={k} class="keycap">
                          {k}
                        </kbd>
                      ),
                    )}
                  </th>
                  <td>{t(c.label)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
