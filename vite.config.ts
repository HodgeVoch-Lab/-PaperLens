import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createApi } from './server/api.mjs'
import { createAiSettingsStore } from './server/ai-settings.mjs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['PAPERLENS_AI_PROVIDER', 'PAPERLENS_SOFFICE_PATH', 'DEEPSEEK_', 'OPENAI_'])

  return {
    server: {
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local/**'] },
      watch: { ignored: ['**/.local/**'] },
    },
    plugins: [
      react(),
      {
        name: 'paperlens-api',
        configureServer(server) {
          const api = createApi({ env, settings: createAiSettingsStore() })
          server.middlewares.use((request, response, next) => {
            if (!request.url?.startsWith('/api/')) return next()
            void api(request, response)
          })
        },
      },
    ],
    build: {
      target: ['chrome111', 'edge111', 'firefox114', 'safari17', 'ios17'],
      rollupOptions: {
        output: {
          manualChunks: (id) => id.includes('/pdfjs-dist/') && !id.endsWith('?url') ? 'pdf-renderer' : undefined,
        },
      },
    },
  }
})
