import { signal } from '@preact/signals';
import type { BackendName } from './renderer';

export interface DebugStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  backend: BackendName | '...';
  quality: string;
}

export const debugStats = signal<DebugStats>({
  fps: 0,
  drawCalls: 0,
  triangles: 0,
  backend: '...',
  quality: 'auto',
});
