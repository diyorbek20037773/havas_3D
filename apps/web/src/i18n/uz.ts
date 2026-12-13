export interface Dict {
  appName: string;
  demoPrices: string;
  debug: { fps: string; drawCalls: string; triangles: string; backend: string; quality: string };
}

export const uz: Dict = {
  appName: 'Havas 3D',
  demoPrices: 'Demo narxlar',
  debug: {
    fps: 'FPS',
    drawCalls: 'Draw calls',
    triangles: 'Uchburchaklar',
    backend: 'Backend',
    quality: 'Sifat',
  },
};
