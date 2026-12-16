import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { ImageRegion } from './types'

const maxSide = 1700
const maxDataLength = 2_800_000

export async function renderImageRegion(pdf: PDFDocumentProxy, region: ImageRegion, scale: number, signal: AbortSignal) {
  const page = await pdf.getPage(region.page)
  signal.throwIfAborted()
  const { rect } = region
  const base = page.getViewport({ scale: 1 })
  const factor = Math.min(Math.max(2, 2.5 * scale), maxSide / (base.width * rect.width), maxSide / (base.height * rect.height))
  const viewport = page.getViewport({ scale: factor })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(rect.width * viewport.width))
  canvas.height = Math.max(1, Math.round(rect.height * viewport.height))
  const task = page.render({ canvas, viewport, background: '#fff',
    transform: [1, 0, 0, 1, -rect.x * viewport.width, -rect.y * viewport.height] })
  const cancel = () => task.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await task.promise
    signal.throwIfAborted()
    const png = canvas.toDataURL('image/png')
    const image = png.length <= maxDataLength ? png : canvas.toDataURL('image/jpeg', 0.91)
    if (image.length > maxDataLength || !image.startsWith('data:image/')) {
      throw new Error('选区图片无法发送，请框选较小的区域。')
    }
    return image
  } finally {
    signal.removeEventListener('abort', cancel)
    canvas.width = 0
    canvas.height = 0
  }
}
