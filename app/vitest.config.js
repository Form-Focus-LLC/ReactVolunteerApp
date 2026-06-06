import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './tests/setup.js',
    // Security-rules tests talk to the emulator, run them via test:rules instead.
    exclude: ['tests/rules/**', 'tests/e2e/**', 'node_modules/**'],
    coverage: { provider: 'v8', reporter: ['text', 'html'], include: ['src/utils/**', 'src/context/**'] },
  },
});