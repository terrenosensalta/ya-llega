import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Proxy para usar el GPS de SAETA (Redbus) desde el navegador en desarrollo.
// En la APK las llamadas salen directo por HTTP nativo (CapacitorHttp).
const redbusProxy = {
  '/redbus': {
    target: 'https://salta.miredbus.com.ar',
    changeOrigin: true,
    secure: true,
    rewrite: (path: string) => path.replace(/^\/redbus/, ''),
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy: redbusProxy },
  preview: { proxy: redbusProxy },
})
