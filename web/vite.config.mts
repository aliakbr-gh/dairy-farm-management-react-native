import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Development preview only. It swaps the four native pieces (SQLite, files, Google, React Native)
// for browser ones; every screen, query and rule is the app's own code.
export default defineConfig({
  root: path('.'),
  plugins: [react()],
  define: { __DEV__: 'true', 'process.env.NODE_ENV': '"development"', global: 'globalThis' },
  resolve: {
    extensions: ['.web.tsx', '.web.ts', '.web.mjs', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.json'],
    alias: [
      { find: /^react-native$/, replacement: 'react-native-web' },
      { find: /^.*\/db\/driver$/, replacement: path('./stubs/driver.ts') },
      { find: /^.*\/(backup\/)?files$/, replacement: path('./stubs/files.ts') },
      { find: /^.*\/(backup\/)?googleAuth$/, replacement: path('./stubs/googleAuth.ts') },
    ],
  },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: { outDir: path('./dist'), emptyOutDir: true, minify: false },
  server: { fs: { allow: [path('..')] } },
});
