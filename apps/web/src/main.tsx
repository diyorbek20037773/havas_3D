import { render } from 'preact';
import { brand, neutral } from './config/brand';
import { createRenderer } from './engine/renderer';
import { createEmptyScene, startLoop } from './engine/scene';
import { bootNav } from './nav/world';
import { pickProduct } from './products';
import { createPlayer } from './player/player';
import '@fontsource-variable/rubik/wght.css';
import './styles.css';
import './hud.css';
import './state/audio';
import { App } from './ui/App';
import { DebugPanel } from './ui/DebugPanel';

function applyBrandVars(): void {
  const s = document.documentElement.style;
  s.setProperty('--brand-green', brand.green);
  s.setProperty('--brand-yellow', brand.yellow);
  s.setProperty('--brand-orange', brand.orange);
  s.setProperty('--brand-white', brand.white);
  s.setProperty('--grey-900', neutral.grey900);
  s.setProperty('--grey-700', neutral.grey700);
  s.setProperty('--grey-500', neutral.grey500);
  s.setProperty('--grey-300', neutral.grey300);
  s.setProperty('--grey-100', neutral.grey100);
}

async function bootstrap3D(app: HTMLElement): Promise<void> {
  const canvas = document.createElement('canvas');
  app.prepend(canvas);
  const { renderer, backend } = await createRenderer(canvas);
  const { scene, camera } = createEmptyScene();
  startLoop(renderer, scene, camera, backend);
  createPlayer({ camera, scene, domElement: canvas, pickProduct });
}

function bootstrap(): void {
  const app = document.getElementById('app');
  if (!app) throw new Error('#app not found');
  applyBrandVars();

  const ui = document.createElement('div');
  ui.id = 'ui';
  app.appendChild(ui);
  render(<App />, ui);

  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    const dbg = document.createElement('div');
    app.appendChild(dbg);
    render(<DebugPanel />, dbg);
  }

  bootNav().catch((e: unknown) => console.error('nav init failed', e));
  bootstrap3D(app).catch((e: unknown) => console.error('3D init failed', e));
}

bootstrap();
