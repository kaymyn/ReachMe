import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // FastAPI address used by the dev/preview proxy (server-side only, not bundled)
  const apiTarget = env.REACHME_API_PROXY_TARGET || 'http://127.0.0.1:8000'

  const proxy = {
    // browser pages (including /report/:qrCode) are served by React;
    // only /api is forwarded to FastAPI
    '/api': { target: apiTarget, changeOrigin: false },
  }

  return {
    plugins: [react()],
    // REACHME_DEV_HOST=0.0.0.0 (in .env.local) exposes the dev server to the LAN
    // so phones can open QR links; unset = this computer only
    server: { proxy, host: env.REACHME_DEV_HOST || undefined },
    preview: { proxy },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.js'],
      css: false,
      include: ['src/**/*.test.{js,jsx}'],
    },
  }
})
