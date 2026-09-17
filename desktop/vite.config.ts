import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';
import path from 'node:path';

export default {
  envDir: '../app',
  resolve: {
    alias: {
      '@app': path.resolve(__dirname, '../app/src'),
      '@runtime/app-context': path.resolve(__dirname, 'src/context/AppContext.tsx'),
      '@runtime/firebase': path.resolve(__dirname, 'src/firebase.ts'),
    },
    dedupe: ['react', 'react-dom', 'firebase'],
  },
  server: {
    fs: { allow: ['..'] },
  },
  plugins: [
    react(),
    electron({
      main: { entry: 'electron/main.ts' },
      preload: { input: 'electron/preload.ts' },
    }) as any,
  ],
  base: './',
};
