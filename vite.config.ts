import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { TERMS_V2_RELEASE } from './src/services/legal/termsRelease';

const basePath = process.env.BASE_PATH || '/';
const apiPort = Number(process.env.WAKILISHA_V2_API_PORT || 4176);

export default defineConfig({
  plugins: [react()],
  base: basePath,
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  define: {
    __BASE_PATH__: JSON.stringify(basePath),
    __WK_TERMS_V2_ENACTED__: JSON.stringify(TERMS_V2_RELEASE !== null),
  },
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    proxy: {
      '/__wakilisha-v2-api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: false,
        rewrite: (requestPath) => requestPath.replace(/^\/__wakilisha-v2-api/, ''),
      },
    },
  },
});
