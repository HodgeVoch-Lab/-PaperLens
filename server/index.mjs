import { createServer } from 'node:http'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve, relative, extname, isAbsolute, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi } from './api.mjs'
import { createAiSettingsStore } from './ai-settings.mjs'

const captureCommand = process.env.PAPERLENS_CAPTURE_BRIDGE
const desktopPdfInbox = process.env.PAPERLENS_OPEN_PDF_INBOX
try {
  process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const settings = createAiSettingsStore(process.env.PAPERLENS_AI_SETTINGS_FILE || undefined)
// Only the launcher provides the command before startup and owns the private stdout pipe.
const requestDesktopCapture = /^PAPERLENS_CAPTURE:[a-f0-9]{32}$/.test(captureCommand ?? '') ?
  () => process.stdout.write(`${captureCommand}\n`) : undefined
const api = createApi({ settings, requestDesktopCapture, desktopPdfInbox })
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.pdf': 'application/pdf', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.woff2': 'font/woff2',
}

const host = process.env.PAPERLENS_HOST || '127.0.0.1'
const port = Number(process.env.PAPERLENS_PORT || 4173)

createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  if (request.url?.startsWith('/api/')) {
    await api(request, response)
    return
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405).end()
    return
  }
  try {
    const path = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname)
    const file = resolve(root, `.${path === '/' ? '/index.html' : path}`)
    const within = relative(root, file)
    if (!within || within === '..' || within.startsWith(`..${sep}`) || isAbsolute(within)) {
      response.writeHead(404).end()
      return
    }
    const info = await stat(file)
    if (!info.isFile()) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    if (request.method === 'HEAD') response.end()
    else createReadStream(file).on('error', () => response.destroy()).pipe(response)
  } catch {
    if (!response.headersSent) response.writeHead(404)
    response.end()
  }
}).listen(port, host, () => console.log(`PaperLens http://${host}:${port}`))
