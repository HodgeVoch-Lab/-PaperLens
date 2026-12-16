import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { LocateFixed } from 'lucide-react'
import MathText from './MathText'
import { translationBlocks } from './page-translation'
import { paragraphPositions, translationSections } from './translation-layout'
import type { PageRect, PageTranslation, TranslationBlock } from './types'

function EquationImage({ source, rect, width, height, painted, expression }: {
  source: RefObject<HTMLCanvasElement | null>
  rect: PageRect
  width: number
  height: number
  painted: boolean
  expression: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const original = source.current
    const image = canvas.current
    if (!painted || !original || !image) return
    const w = Math.max(1, Math.round(rect.width * original.width))
    const h = Math.max(1, Math.round(rect.height * original.height))
    image.width = w
    image.height = h
    image.getContext('2d')?.drawImage(original, rect.x * original.width, rect.y * original.height,
      rect.width * original.width, rect.height * original.height, 0, 0, w, h)
  }, [painted, source, rect, width, height])
  return <canvas ref={canvas} className="translated-equation-image" role="img" aria-label={`原文公式 ${expression}`}
    style={{ width: rect.width * width, height: rect.height * height, visibility: painted ? 'visible' : 'hidden' }} />
}

export default function TranslatedPage({ translation, width, height, pageHeight, top, position, onLocate, onHeight, page, source, painted }: {
  translation: PageTranslation
  width: number
  height: number
  pageHeight: number
  top: number
  position: (y: number) => number
  onLocate: (rect: PageRect) => void
  onHeight: (height: number) => void
  page: PDFPageProxy | undefined
  source: RefObject<HTMLCanvasElement | null>
  painted: boolean
}) {
  const panel = useRef<HTMLElement>(null)
  const [original, setOriginal] = useState<{ page: PDFPageProxy; blocks: TranslationBlock[] }>()
  const originals = original?.page === page ? original?.blocks : undefined
  const sections = useMemo(() => translationSections(translation.blocks, originals), [translation.blocks, originals])

  useEffect(() => {
    if (!page) return
    let active = true
    void translationBlocks(page).then((blocks) => { if (active) setOriginal({ page, blocks }) }).catch(() => {})
    return () => { active = false }
  }, [page])

  useLayoutEffect(() => {
    const current = panel.current
    if (!current) return
    const side = current
    const paragraphs = Array.from(side.children) as HTMLElement[]
    function arrange() {
      const placements = paragraphPositions(sections, paragraphs.map((item) => item.offsetHeight), width, height, position)
      let bottom = pageHeight
      placements.forEach((placement, index) => {
        paragraphs[index].style.top = `${placement.top}px`
        bottom = Math.max(bottom, placement.bottom + 12)
      })
      const nextHeight = Math.ceil(bottom)
      side.style.height = `${nextHeight}px`
      onHeight(nextHeight)
    }
    arrange()
    const observer = new ResizeObserver(arrange)
    paragraphs.forEach((paragraph) => observer.observe(paragraph))
    return () => observer.disconnect()
  }, [sections, width, height, pageHeight, position, onHeight])

  return <aside className="translated-page" ref={panel} aria-label={`第 ${translation.page} 页中文译文`} style={{ width, top }}>
    {sections.map(({ text, rect, fontHeight, equation, index }) =>
      <div className="translated-paragraph" key={index} style={{ left: `${rect.x * 100}%`, width: `${rect.width * 100}%`,
        fontSize: Math.max(6, fontHeight * height * .91) }}>
        {equation ? <EquationImage source={source} rect={rect} width={width} height={height} painted={painted} expression={text} /> :
          <div className="translated-paragraph-text"><MathText text={text} /></div>}
        <button type="button" className="translated-locate" aria-label={`定位第 ${index + 1} 段原文`} title="定位原文"
          onClick={() => onLocate(rect)}><LocateFixed size={14} /></button>
      </div>)}
  </aside>
}
