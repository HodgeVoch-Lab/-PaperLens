import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PageRect } from './types'

GlobalWorkerOptions.workerSrc = workerUrl

class BlobPdfRanges extends PDFDataRangeTransport {
  private stopped = false

  constructor(private readonly file: Blob, private readonly onError: (error: unknown) => void) {
    super(file.size, null, true)
  }

  async requestDataRange(begin: number, end: number) {
    try {
      const bytes = await this.file.slice(begin, end).arrayBuffer()
      if (!this.stopped) this.onDataRange(begin, new Uint8Array(bytes))
    } catch (error) {
      if (!this.stopped) this.onError(error)
    }
  }

  abort() {
    this.stopped = true
  }
}

export function openPdf(source: string | Blob) {
  const assets = new URL(`${import.meta.env.BASE_URL}pdfjs/`, location.href).href
  const options = {
    cMapUrl: `${assets}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${assets}standard_fonts/`,
    wasmUrl: `${assets}wasm/`,
    iccUrl: `${assets}iccs/`,
  }
  if (typeof source === 'string') return getDocument({ ...options, url: source })
  if (!source.size) return getDocument({ ...options, data: new Uint8Array() })

  // Load requested PDF ranges directly from the stored file, without copying it in full.
  let rejectRead: (error: unknown) => void
  const readFailure = new Promise<never>((_, reject) => { rejectRead = reject })
  const range = new BlobPdfRanges(source, (error) => {
    rejectRead(error)
    void destroy().catch(() => {})
  })
  const task = getDocument({ ...options, range, disableStream: true, disableAutoFetch: true })
  let destroyed: Promise<void> | undefined
  function destroy() {
    range.abort()
    return destroyed ??= task.destroy()
  }
  return { promise: Promise.race([task.promise, readFailure]), destroy }
}

export async function readPdfPageCount(file: Blob) {
  const task = openPdf(file)
  try {
    return (await task.promise).numPages
  } finally {
    await task.destroy().catch(() => {})
  }
}

export type TextIndex = { text: string; runs: { start: number; length: number; height: number }[] }
export type TextTarget = { page: number; start: number; length: number; source?: 'outline' | 'external' }
export type SearchHit = TextTarget & { snippet: string }

type TextItem = { str: string; hasEOL: boolean; height: number; transform: number[] }

export function indexPage(items: ({ type: string } | TextItem)[]): TextIndex {
  let text = ''
  const runs = []
  let previous: TextItem | undefined
  let lineEnded = false
  for (const item of items) {
    if (!('str' in item)) continue
    if (item.str.trim() && previous && lineEnded) {
      const gap = Math.abs(item.transform[5] - previous.transform[5])
      if (gap > 2 * Math.max(item.height, previous.height)) text += '\n\n'
    }
    runs.push({ start: text.length, length: item.str.length, height: item.height })
    text += item.str + (item.hasEOL ? ' ' : '')
    if (item.str.trim()) {
      previous = item
      lineEnded = item.hasEOL
    } else {
      lineEnded ||= item.hasEOL
    }
  }
  return { text, runs }
}

const documentText = new WeakMap<PDFDocumentProxy, Map<number, Promise<TextIndex>>>()

export function readPageText(pdf: PDFDocumentProxy, number: number) {
  let pages = documentText.get(pdf)
  if (!pages) {
    pages = new Map()
    documentText.set(pdf, pages)
  }
  const existing = pages.get(number)
  if (existing) return existing
  const pending = pdf.getPage(number).then((page) => page.getTextContent())
    .then((content) => indexPage(content.items))
  pages.set(number, pending)
  void pending.catch(() => pages.delete(number))
  return pending
}

export function findInText(index: Pick<TextIndex, 'text'>, query: string, page: number, limit = Infinity): SearchHit[] {
  const escaped = query.trim().split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!escaped[0]) return []
  const pattern = new RegExp(escaped.join('\\s+'), 'giu')
  const hits: SearchHit[] = []
  for (const match of index.text.matchAll(pattern)) {
    if (hits.length >= limit) break
    const start = match.index
    const left = Math.max(0, start - 32)
    const right = Math.min(index.text.length, start + match[0].length + 38)
    hits.push({
      page,
      start,
      length: match[0].length,
      snippet: `${left ? '…' : ''}${index.text.slice(left, right).trim()}${right < index.text.length ? '…' : ''}`,
    })
  }
  return hits
}

export async function searchPdf(pdf: PDFDocumentProxy, query: string, signal: AbortSignal) {
  const hits: SearchHit[] = []
  for (let page = 1; page <= pdf.numPages && !signal.aborted; page += 1) {
    hits.push(...findInText(await readPageText(pdf, page), query, page))
  }
  return hits
}

export function relativeRects(rects: DOMRectList | DOMRect[], page: DOMRect): PageRect[] {
  const result: PageRect[] = []
  for (const rect of Array.from(rects).sort((a, b) => a.top - b.top || a.left - b.left)) {
    const left = Math.max(rect.left, page.left)
    const top = Math.max(rect.top, page.top)
    const right = Math.min(rect.right, page.right)
    const bottom = Math.min(rect.bottom, page.bottom)
    if (right - left < 1 || bottom - top < 1) continue
    const next = { x: (left - page.left) / page.width, y: (top - page.top) / page.height,
      width: (right - left) / page.width, height: (bottom - top) / page.height }
    const previous = result.at(-1)
    if (previous && Math.abs(previous.y - next.y) < 2 / page.height &&
      Math.abs(previous.height - next.height) < 2 / page.height &&
      next.x <= previous.x + previous.width + 2 / page.width && next.x >= previous.x) {
      previous.width = Math.max(previous.x + previous.width, next.x + next.width) - previous.x
    } else {
      result.push(next)
    }
  }
  return result
}

export function rectsForHit(index: TextIndex, textDivs: HTMLElement[], hit: TextTarget) {
  const rects: DOMRect[] = []
  const end = hit.start + hit.length
  index.runs.forEach(({ start, length }, item) => {
    if (start >= end || start + length <= hit.start) return
    const node = textDivs[item]?.firstChild
    if (!node || node.nodeType !== Node.TEXT_NODE) return
    const range = document.createRange()
    range.setStart(node, Math.max(0, hit.start - start))
    range.setEnd(node, Math.min(length, end - start))
    rects.push(...range.getClientRects())
  })
  return rects
}

export function selectionContext(index: TextIndex, textDivs: HTMLElement[], range: Range, quote: string) {
  const spanIndex = textDivs.indexOf(range.startContainer.parentElement as HTMLElement)
  const endIndex = textDivs.indexOf(range.endContainer.parentElement as HTMLElement)
  const start = spanIndex >= 0 ? index.runs[spanIndex].start + range.startOffset : index.text.indexOf(quote)
  const end = endIndex >= 0 ? index.runs[endIndex].start + range.endOffset : start + quote.length
  if (start < 0) return { context: quote }
  const before = index.text.slice(Math.max(0, start - 250), start).split('\n\n').at(-1) ?? ''
  const after = index.text.slice(end, end + 250).split('\n\n')[0]
  const wholeSentence = /[.!?]$/.test(quote) || quote.split(/\s+/).length > 5
  const earlier = [...before.matchAll(/[.!?]\s+/g)]
  const later = [...after.matchAll(/[.!?](?:\s|$)/g)]
  const sentenceStart = earlier.at(wholeSentence ? -2 : -1)
  const endsAtPunctuation = /[.!?]$/.test(quote)
  const sentenceEnd = later[wholeSentence && !endsAtPunctuation ? 1 : 0]
  const prefix = sentenceStart ? before.slice(sentenceStart.index + sentenceStart[0].length) : before
  const suffix = !after ? '' : sentenceEnd ? after.slice(0, sentenceEnd.index + 1) : after
  return { start, end, context: (prefix + index.text.slice(start, end) + suffix).replace(/\s+/g, ' ').trim() || quote }
}
