import { createHash } from 'node:crypto'
import { readFile, rename, stat, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { LocalPdfError, streamLocalPdf } from './local-pdf.mjs'
import { findZoteroPdf, normalizedPdfPath } from './zotero.mjs'

const lifetime = 5 * 60 * 1000

async function takeTicket(inbox, token) {
  const ticket = join(inbox, token + '.ticket')
  const claimed = ticket + '.claimed'
  try {
    await rename(ticket, claimed)
  } catch {
    throw new LocalPdfError(404, '这个打开请求已失效。请回到 Zotero 重新打开附件。')
  }
  try {
    const info = await stat(claimed)
    if (Date.now() - info.mtimeMs > lifetime || info.size > 128_000) {
      throw new LocalPdfError(410, '这个打开请求已过期。请回到 Zotero 重新打开附件。')
    }
    return await readFile(claimed, 'utf8')
  } finally {
    await unlink(claimed).catch(() => {})
  }
}

export async function openDesktopPdf(response, { inbox, token, fetcher, send }) {
  try {
    const path = await takeTicket(inbox, token)
    if (extname(path).toLowerCase() !== '.pdf') throw new LocalPdfError(422, 'PaperLens 只能用此入口打开 PDF。')
    const zotero = await findZoteroPdf(fetcher, path).catch(() => undefined)
    const source = {
      id: zotero ? `zotero-${zotero.instance}-${zotero.key}` :
        `desktop-${createHash('sha256').update(normalizedPdfPath(path)).digest('hex')}`,
      zoteroKey: zotero?.key,
      name: (zotero?.title || basename(path, extname(path))).slice(0, 180),
      tags: zotero?.tags.slice(0, 12).map((tag) => tag.slice(0, 32)) ?? [],
    }
    await streamLocalPdf(path, response, { 'X-PaperLens-Document': encodeURIComponent(JSON.stringify(source).toWellFormed()) })
  } catch (error) {
    if (response.headersSent || response.destroyed) { response.destroy(); return }
    send(response, error instanceof LocalPdfError ? error.status : 500, {
      error: error instanceof LocalPdfError ? error.message : '无法打开 PDF。请回到 Zotero 重试。',
    })
  }
}
