import { defineConfig } from 'vite'
export default defineConfig({
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**'] } },
})
