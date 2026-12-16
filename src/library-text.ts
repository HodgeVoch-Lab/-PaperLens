import { indexPage, openPdf } from './pdf'
import { demoPaper, getPaperFile } from './storage'

type PageVisitor = (page: number, text: string, pageCount: number) => void | Promise<void>
const textCache = new Map<string, { pages: string[]; length: number }>()
const maximumCachedText = 4_000_000
const maximumCachedPapers = 16
let cachedTextLength = 0

export async function paperPdfSource(paperId: string): Promise<string | Blob> {
  if (paperId === demoPaper.id) return `${import.meta.env.BASE_URL}reading-sample.pdf`
  const file = await getPaperFile(paperId)
  if (!file) throw new Error('找不到文献的 PDF 文件。')
  return file
}

function cachePaper(id: string, pages: string[], length: number) {
  cachedTextLength -= textCache.get(id)?.length ?? 0
  textCache.delete(id)
  for (const [oldId, old] of textCache) {
    if (textCache.size < maximumCachedPapers && cachedTextLength + length <= maximumCachedText) break
    textCache.delete(oldId)
    cachedTextLength -= old.length
  }
  textCache.set(id, { pages, length })
  cachedTextLength += length
}

export async function scanPaperText(id: string, signal: AbortSignal, visit: PageVisitor) {
  signal.throwIfAborted()
  const cached = textCache.get(id)
  if (cached) {
    textCache.delete(id)
    textCache.set(id, cached)
    for (let i = 0; i < cached.pages.length; i++) {
      signal.throwIfAborted()
      await visit(i + 1, cached.pages[i], cached.pages.length)
      // Let input and paint events run while searching a previously indexed book.
      if (i % 32 === 31) await new Promise((resolve) => setTimeout(resolve, 0))
    }
    signal.throwIfAborted()
    return
  }

  const source = await paperPdfSource(id)
  signal.throwIfAborted()
  const task = openPdf(source)
  let destruction: Promise<void> | undefined
  function dispose() {
    return destruction ??= task.destroy().catch(() => {})
  }

  signal.addEventListener('abort', dispose, { once: true })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    let length = 0
    for (let page = 1; page <= pdf.numPages; page++) {
      signal.throwIfAborted()
      // No persistent cache is created for the PDF itself.
      const content = await (await pdf.getPage(page)).getTextContent()
      const { text } = indexPage(content.items)
      length += text.length
      if (length <= maximumCachedText) pages.push(text)
      else pages.length = 0
      signal.throwIfAborted()
      await visit(page, text, pdf.numPages)
    }
    signal.throwIfAborted()
    if (length <= maximumCachedText) cachePaper(id, pages, length)
  } finally {
    signal.removeEventListener('abort', dispose)
    await dispose()
  }
}
