import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base: the build runs from any folder or subpath.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  preview: { host: '127.0.0.1', port: 5181, strictPort: true },
});
