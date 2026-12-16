import { useEffect, useRef, useState } from 'react'
import { TextLayer, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { paperPdfSource } from './library-text'
import { indexPage, openPdf, type TextIndex } from './pdf'
import type { TextBounds } from './page-layout'

export function pdfError(error: unknown) {
  const name = error instanceof Error ? error.name : ''
  if (name === 'PasswordException') return '此 PDF 已加密，请先在 PDF 工具中解除密码保护。'
  if (name === 'InvalidPDFException') return '这个文件无法解析，请检查 PDF 是否损坏。'
  return '无法打开 PDF，请检查文件后重试。'
}

export function usePdfDocument(paperId: string | undefined): { pdf?: PDFDocumentProxy; error?: string } {
  const [result, setResult] = useState<{ id: string; pdf?: PDFDocumentProxy; error?: string }>()

  useEffect(() => {
    if (!paperId) return
    let active = true
    let task: ReturnType<typeof openPdf> | undefined
    async function load(id: string) {
      try {
        const source = await paperPdfSource(id)
        if (!active) return
        task = openPdf(source)
        const pdf = await task.promise
        if (active) setResult({ id, pdf })
      } catch (error) {
        if (active) setResult({ id, error: pdfError(error) })
      }
    }
    void load(paperId)
    return () => {
      active = false
      void task?.destroy().catch(() => {})
    }
  }, [paperId])

  return result?.id === paperId ? result ?? {} : {}
}

type PageText = { textLayer: TextLayer; index: TextIndex; bounds: TextBounds[]; scale: number }

export function usePdfPage(pdf: PDFDocumentProxy, number: number, width: number, estimatedRatio: number) {
  const [page, setPage] = useState<PDFPageProxy>()
  const [error, setError] = useState('')
  const [paint, setPaint] = useState<PageText>()
  const sheet = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const size = page?.getViewport({ scale: 1 })
  const scale = size ? width / size.width : 1
  const viewport = page?.getViewport({ scale })
  const height = viewport?.height ?? width * estimatedRatio
  const painted = paint?.scale === scale && !error

  useEffect(() => {
    let active = true
    pdf.getPage(number).then((loaded) => {
      if (active) {
        setPage(loaded)
        setError('')
      }
    }, () => {
      if (active) setError('无法读取此页。')
    })
    return () => { active = false }
  }, [pdf, number])

  useEffect(() => {
    const visibleCanvas = canvas.current
    const container = layer.current
    if (!page || !visibleCanvas || !container) return
    let active = true
    let textLayer: TextLayer | undefined
    const nextViewport = page.getViewport({ scale })
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(12_000_000 / (nextViewport.width * nextViewport.height)))
    visibleCanvas.width = Math.ceil(nextViewport.width * ratio)
    visibleCanvas.height = Math.ceil(nextViewport.height * ratio)
    container.replaceChildren()
    setPaint(undefined)
    setError('')
    const render = page.render({
      canvas: visibleCanvas,
      viewport: nextViewport,
      transform: [ratio, 0, 0, ratio, 0, 0],
    })
    const textPaint = page.getTextContent().then(async (content) => {
      if (!active) return
      const index = indexPage(content.items)
      container.lang = content.lang || 'en'
      textLayer = new TextLayer({ textContentSource: content, container, viewport: nextViewport })
      await textLayer.render()
      const top = sheet.current?.getBoundingClientRect().top ?? 0
      const bounds = textLayer.textDivs.map((div) => {
        const rect = div.getBoundingClientRect()
        return { top: rect.top - top, bottom: rect.bottom - top }
      })
      return { textLayer, index, bounds, scale }
    })
    Promise.all([render.promise, textPaint]).then(([, pageText]) => {
      if (active && pageText) setPaint(pageText)
    }, () => {
      if (active) setError('此页渲染失败，请尝试切换页面或重新打开 PDF。')
    })
    return () => {
      active = false
      render.cancel()
      textLayer?.cancel()
    }
  }, [page, scale])

  return { page, canvas, layer, sheet, height, scale, rotation: viewport?.rotation ?? 0, paint: painted ? paint : undefined, painted, error }
}
