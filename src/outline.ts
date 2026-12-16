import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { findInText, readPageText, type TextIndex } from './pdf'
import { readingService } from './reading'
import type { OutlineEntry, OutlineSection, OutlineSource, PaperOutline } from './types'

const pagesPerRequest = 20
const pageTextLimit = 1700
const headingPattern = /^(?:[0-9]+(?:\.[0-9]+)*[.)]?\s+\p{L}|(?:chapter|part|section)\s+\S|第[一二三四五六七八九十百\d]+[章节篇部]|abstract$|introduction$|methods$|results$|discussion$|conclusions?$)/iu

function excerptsFor({ text, runs }: TextIndex) {
  if (!text.trim()) return []
  if (text.length <= pageTextLimit) return [text.trim()]

  // Include the page opening and ending, then look for headings outside those excerpts.
  const beginning = 920
  const ending = text.length - 260
  const sizes = runs.filter((run) => run.length >= 45 && run.height > 0).map((run) => run.height).sort((a, b) => a - b)
  const bodyHeight = sizes[Math.floor(sizes.length / 2)] ?? 0
  const candidates = runs.filter((run) => run.start + run.length > beginning && run.start < ending && run.length <= 130)
    .map((run) => ({ ...run, line: text.slice(run.start, run.start + run.length).trim() }))
    .filter(({ line, height }) => line.length >= 3 && (headingPattern.test(line) || (bodyHeight > 0 && height > bodyHeight * 1.15)))
  const selected = new Set<string>()
  let available = pageTextLimit - beginning - (text.length - ending)
  for (const { line } of candidates) {
    if (line.length > available || selected.has(line)) continue
    selected.add(line)
    available -= line.length
    if (selected.size === 8) break
  }
  if (selected.size === 0) {
    const center = Math.floor((beginning + ending - available) / 2)
    selected.add(text.slice(center, center + available).trim())
  }
  return [text.slice(0, beginning).trim(), ...selected, text.slice(ending).trim()].filter(Boolean)
}

function locateEntry(entry: OutlineEntry, index: TextIndex): OutlineSection | undefined {
  const hits = findInText(index, entry.anchor, entry.page)
  // Where a heading also appears in a running header, prefer the larger original text.
  let best = hits[0]
  let height = -1
  for (const hit of hits) {
    const run = index.runs.find(({ start, length }) => hit.start >= start && hit.start < start + length)
    if (run && run.height > height) {
      height = run.height
      best = hit
    }
  }
  if (best) return { ...entry, start: best.start, length: best.length }
}

export async function createOutline(pdf: PDFDocumentProxy, signal: AbortSignal, onProgress: (page: number) => void): Promise<PaperOutline> {
  const sections: OutlineSection[] = []
  let pagesWithoutText = 0

  for (let first = 1; first <= pdf.numPages; first += pagesPerRequest) {
    const last = Math.min(first + pagesPerRequest - 1, pdf.numPages)
    const pages: OutlineSource[] = []
    const indexes = new Map<number, TextIndex>()
    for (let page = first; page <= last; page++) {
      signal.throwIfAborted()
      const index = await readPageText(pdf, page)
      const excerpts = excerptsFor(index)
      if (excerpts.length) {
        pages.push({ page, excerpts })
        indexes.set(page, index)
      } else {
        pagesWithoutText++
      }
      onProgress(page - 1)
    }
    signal.throwIfAborted()
    if (pages.length) {
      const result = await readingService.outline(pages, signal)
      signal.throwIfAborted()
      for (const entry of result.sections) {
        const index = indexes.get(entry.page)
        const section = index && locateEntry(entry, index)
        if (section) sections.push(section)
      }
    }
    onProgress(last)
  }

  if (pagesWithoutText === pdf.numPages) throw new Error('此 PDF 没有可提取的文字。扫描件需要先进行 OCR。')
  if (!sections.length) throw new Error('AI 没有找到可定位的章节。请确认 PDF 的文字能被选中，或重试生成。')
  sections.sort((a, b) => a.page - b.page || a.start - b.start)
  const unique = sections.filter((section, i) => i === 0 ||
    sections[i - 1].page !== section.page || sections[i - 1].start !== section.start)
  return { sections: unique, pagesWithoutText }
}
