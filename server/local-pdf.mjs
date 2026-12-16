import { open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { documentLimitBytes, documentLimitMB } from './document-limits.mjs'

const signature = Buffer.from('%PDF-')

export class LocalPdfError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function streamLocalPdf(path, response, headers = {}) {
  let handle
  try {
    if (!isAbsolute(path) || (process.platform === 'win32' && !/^[a-z]:[/\\]/i.test(path))) throw new Error()
    handle = await open(path)
  } catch {
    throw new LocalPdfError(404, '本机找不到 PDF。请先在 Zotero 中打开或下载这个附件，再重试。')
  }
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw new LocalPdfError(404, 'PDF 文件不可用。')
    if (info.size > documentLimitBytes) throw new LocalPdfError(413, `这个 PDF 超过 PaperLens 的 ${documentLimitMB} MB 导入限制。`)
    const header = Buffer.alloc(Math.min(info.size, 1024))
    await handle.read(header, 0, header.length, 0)
    if (!header.includes(signature)) throw new LocalPdfError(422, '该文件不是可读的 PDF。')
    response.writeHead(200, {
      ...headers,
      'Content-Type': 'application/pdf',
      'Content-Length': info.size,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    await pipeline(handle.createReadStream({ start: 0 }), response)
  } finally {
    await handle.close()
  }
}
