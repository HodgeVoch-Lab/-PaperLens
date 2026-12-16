import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { translationBatches, translationBlocks } from './page-translation'
import { readingService } from './reading'
import { listPageTranslations, savePageTranslation } from './storage'
import type { AcademicTerm, PageTranslation, ReadingStatus } from './types'

export function usePageTranslation(paperId: string | undefined, pdf: PDFDocumentProxy | undefined, status: ReadingStatus | undefined,
  terms: AcademicTerm[], openSettings: () => void) {
  const [stored, setStored] = useState(new Map<number, PageTranslation>())
  const [visible, setVisible] = useState(new Set<number>())
  const [message, setMessage] = useState<{ page: number; text: string }>()
  const [progress, setProgress] = useState<{ page: number; text: string }>()
  const active = useRef<AbortController>(undefined)

  useEffect(() => {
    let mounted = true
    if (paperId) void listPageTranslations(paperId).then((translations) => {
      if (mounted) setStored((current) => new Map([...translations.map((item) => [item.page, item] as const), ...current]))
    }).catch(() => {})
    return () => {
      mounted = false
      active.current?.abort()
      active.current = undefined
    }
  }, [paperId])

  function show(page: number, open: boolean) {
    setVisible((previous) => {
      const next = new Set(previous)
      if (open) next.add(page)
      else next.delete(page)
      return next
    })
  }

  async function translate(page: number) {
    if (!pdf || !paperId || active.current) return false
    setMessage(undefined)
    if (status?.mode !== 'ai') {
      setMessage({ page, text: '翻译本页需要连接 AI 服务。' })
      openSettings()
      return false
    }
    const controller = new AbortController()
    active.current = controller
    setProgress({ page, text: '正在读取本页文字…' })
    try {
      const blocks = await translationBlocks(await pdf.getPage(page))
      controller.signal.throwIfAborted()
      if (!blocks.length) throw new Error('本页没有可翻译的文字层。扫描件可先用框选图片翻译。')
      const batches = translationBatches(blocks)
      let provider: PageTranslation['provider']
      const output = new Map<number, string>()
      for (const [index, batch] of batches.entries()) {
        setProgress({ page, text: `正在翻译第 ${page} 页${batches.length > 1 ? ` · ${index + 1} / ${batches.length}` : ''}…` })
        const reply = await readingService.translatePage(batch, terms, controller.signal)
        controller.signal.throwIfAborted()
        provider = reply.provider
        for (const { id, text } of reply.blocks) output.set(id, text)
      }
      if (blocks.some((_, index) => !output.get(index)?.trim())) throw new Error('本页有段落未返回译文，请重试。')
      const translation = { id: `${paperId}:${page}`, paperId, page, provider,
        blocks: blocks.map((block, index) => ({ ...block, text: output.get(index)! })) }
      await savePageTranslation(translation)
      if (controller.signal.aborted) return false
      setStored((current) => new Map(current).set(page, translation))
      return true
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage({ page, text: error instanceof Error ? error.message : '翻译本页失败，请重试。' })
      }
      return false
    } finally {
      if (active.current === controller) {
        active.current = undefined
        setProgress(undefined)
      }
    }
  }

  return { stored, visible, show, translate, message, progress, cancel: () => active.current?.abort() }
}
