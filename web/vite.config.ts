import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { homePages } from './homePages.ts';

const liveSite = 'https://red-sky-08a1aa01e.5.azurestaticapps.net';

export default defineConfig({
  // The public address, which search engines need in full. Keep it the same as the API's PUBLIC_APP_URL.
  plugins: [react(), homePages((process.env.SITE_URL || liveSite).replace(/\/$/, ''))],
  server: {
    host: true,
    allowedHosts: true,
    strictPort: false,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? liveSite,
        changeOrigin: true,
      },
    },
  },
});
