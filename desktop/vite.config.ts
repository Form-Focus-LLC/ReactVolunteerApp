import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';

export default {
  envDir: '../app',
  plugins: [
    react(),
    electron({
      main: { entry: 'electron/main.ts' },
      preload: { input: 'electron/preload.ts' },
    }) as any,
  ],
  base: './',
};
