import { defineConfig } from 'vite';

// Яндекс Игры открывают index.html из архива по относительным путям, поэтому base: './'.
// Vite 8 собирает через Rolldown: отдельный файл для Phaser задаётся группой codeSplitting
// (manualChunks в виде объекта Vite 8 не принимает).
export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: mode !== 'production',
    chunkSizeWarningLimit: 2048,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'phaser', test: /node_modules[\\/]phaser[\\/]/ }],
        },
      },
    },
  },
  define: {
    __DEV__: JSON.stringify(mode !== 'production'),
    // Сборка для Яндекса грузит /sdk.js; в разработке — заглушка (src/platform/index.ts).
    __PLATFORM__: JSON.stringify(mode === 'production' ? 'yandex' : 'mock'),
  },
  server: { port: 5173 },
}));
