import { render } from 'preact';
import { createRenderer } from './engine/renderer';
import { createEmptyScene, startLoop } from './engine/scene';
import { DebugPanel } from './ui/DebugPanel';

async function bootstrap(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) throw new Error('#app not found');

  const canvas = document.createElement('canvas');
  app.appendChild(canvas);

  const { renderer, backend } = await createRenderer(canvas);
  const { scene, camera } = createEmptyScene();
  startLoop(renderer, scene, camera, backend);

  if (new URLSearchParams(window.location.search).get('debug') === '1') {
    const ui = document.createElement('div');
    app.appendChild(ui);
    render(<DebugPanel />, ui);
  }
}

void bootstrap();
