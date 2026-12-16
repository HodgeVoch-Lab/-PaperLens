import { Util, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TranslationBlock } from './types'

type Line = { text: string; left: number; right: number; top: number; bottom: number; size: number }

const byPage = new WeakMap<PDFPageProxy, Promise<TranslationBlock[]>>()

export function translationBlocks(page: PDFPageProxy) {
  let pending = byPage.get(page)
  if (!pending) {
    pending = extractBlocks(page)
    byPage.set(page, pending)
    void pending.catch(() => byPage.delete(page))
  }
  return pending
}

async function extractBlocks(page: PDFPageProxy): Promise<TranslationBlock[]> {
  const viewport = page.getViewport({ scale: 1 })
  const unitScale = Math.hypot(viewport.transform[0], viewport.transform[1])
  const { items, styles } = await page.getTextContent()
  const runs = items.flatMap((item): Line[] => {
    if (!('str' in item) || !item.str.trim()) return []
    const { str, width, height, transform, fontName } = item
    const [a, b, c, d, x, y] = Util.transform(viewport.transform, transform)
    const size = Math.hypot(c, d) || height
    if (!size || !width || Math.abs(b) > Math.abs(a) * .2) return []
    const ascent = styles[fontName]?.ascent ?? .84
    const bottom = y + size * (1 - ascent)
    const opposite = x + Math.sign(a) * width * unitScale
    const left = Math.max(0, Math.min(x, opposite))
    const right = Math.min(viewport.width, Math.max(x, opposite))
    if (left >= right || bottom <= 0 || bottom - size >= viewport.height) return []
    return [{ text: str, left, right, top: Math.max(0, bottom - size), bottom: Math.min(viewport.height, bottom), size }]
  }).sort((a, b) => a.bottom - b.bottom || a.left - b.left)

  const rows: Line[][] = []
  for (const run of runs) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0].bottom - run.bottom) <= Math.max(1.6, run.size * .3)) row.push(run)
    else rows.push([run])
  }

  const lines = rows.flatMap((row) => {
    const merged: Line[] = []
    for (const run of row.sort((a, b) => a.left - b.left)) {
      const last = merged.at(-1)
      const gap = last ? run.left - last.right : Infinity
      if (last && gap < Math.min(viewport.width * .019, last.size * 1.45)) {
        last.text += (gap < run.size * .08 || /\s$/.test(last.text) || /^\s/.test(run.text) ? '' : ' ') + run.text
        last.right = Math.max(last.right, run.right)
        last.top = Math.min(last.top, run.top)
        last.bottom = Math.max(last.bottom, run.bottom)
        last.size = Math.max(last.size, run.size)
      } else merged.push({ ...run })
    }
    return merged.map((line) => ({ ...line, text: line.text.trim() }))
  })

  const paragraphs: (Line & { lineLeft: number })[] = []
  for (const line of lines) {
    let previous: (typeof paragraphs)[number] | undefined
    for (let index = paragraphs.length - 1; index >= 0; index -= 1) {
      const block = paragraphs[index]
      const gap = line.top - block.bottom
      const shared = Math.min(block.right, line.right) - Math.max(block.left, line.left)
      if (gap >= -line.size * .18 && gap <= line.size * .85 &&
        Math.abs(line.left - block.lineLeft) < line.size * 2 &&
        Math.abs(line.size - block.size) <= line.size * .16 &&
        shared > Math.min(line.right - line.left, block.right - block.left) * .68 &&
        block.text.length + line.text.length <= 1800) {
        previous = block
        break
      }
    }
    if (!previous) {
      paragraphs.push({ ...line, lineLeft: line.left })
      continue
    }
    previous.text = /\p{L}-$/u.test(previous.text) && /^[a-z]/.test(line.text)
      ? previous.text.slice(0, -1) + line.text : previous.text + ' ' + line.text
    previous.left = Math.min(previous.left, line.left)
    previous.right = Math.max(previous.right, line.right)
    previous.bottom = line.bottom
    previous.lineLeft = line.left
  }

  return paragraphs.map(({ text, left, right, top, bottom, size }) => ({
    text, fontHeight: size / viewport.height,
    rect: { x: left / viewport.width, y: top / viewport.height,
      width: (right - left) / viewport.width, height: (bottom - top) / viewport.height },
  }))
}

export function translationBatches(blocks: TranslationBlock[]) {
  const batches: { id: number; text: string }[][] = []
  let size = 0
  for (const [id, block] of blocks.entries()) {
    let batch = batches.at(-1)
    if (!batch || batch.length === 25 || size + block.text.length > 4200) {
      batch = []
      batches.push(batch)
      size = 0
    }
    batch.push({ id, text: block.text })
    size += block.text.length
  }
  return batches
}
