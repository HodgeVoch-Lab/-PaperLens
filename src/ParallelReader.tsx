import { useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { LibraryDialog } from './LibraryDialogs'
import { usePdfDocument, usePdfPage } from './pdf-hooks'
import type { Paper } from './types'

function ReadingPage({ pdf, page, width }: { pdf: PDFDocumentProxy; page: number; width: number }) {
  const { page: source, sheet, canvas, layer, height, scale, painted, error } = usePdfPage(pdf, page, width, 1.31)
  return <div ref={sheet} className="pdf-sheet" aria-label={`PDF 第 ${page} 页`} data-rendered={painted || Boolean(error)}
    style={{ width, height, '--total-scale-factor': scale * (source?.userUnit ?? 1) } as CSSProperties}>
    <canvas ref={canvas} className="pdf-source" aria-hidden="true" />
    <div ref={layer} className="textLayer" />
    {error ? <div className="pdf-status error" role="alert">{error}</div> :
      !painted && <div className="pdf-status" role="status">正在渲染 PDF…</div>}
  </div>
}

function ReaderPane({ side, papers, paperId, onSelect }: {
  side: string; papers: Paper[]; paperId: string; onSelect: (id: string) => void
}) {
  const paper = papers.find(({ id }) => id === paperId)
  const { pdf, error } = usePdfDocument(paper?.id)
  const [location, setLocation] = useState(paper?.page ?? 1)
  const [pageInput, setPageInput] = useState<string>()
  const [zoom, setZoom] = useState(1)
  const [available, setAvailable] = useState(320)
  const scroll = useRef<HTMLDivElement>(null)
  const pageCount = pdf?.numPages ?? paper?.pageCount ?? 0
  const page = Math.min(location, Math.max(1, pageCount))

  useLayoutEffect(() => {
    const element = scroll.current
    if (!element) return
    function measure() {
      if (element) setAvailable(element.clientWidth)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])

  function navigate(number: number) {
    setPageInput(undefined)
    if (!Number.isFinite(number) || !pageCount) return
    setLocation(Math.max(1, Math.min(pageCount, Math.trunc(number))))
    scroll.current?.scrollTo({ top: 0 })
  }

  function submitPage(event: FormEvent) {
    event.preventDefault()
    navigate(pageInput?.trim() ? Number(pageInput) : page)
  }

  function fit() {
    setZoom(1)
    scroll.current?.scrollTo({ left: 0 })
  }

  return <section className="parallel-pane" aria-label={`${side}阅读区`}>
    <div className="parallel-controls">
      <label className="parallel-document">{side}文献
        <select value={paperId} onChange={(event) => onSelect(event.target.value)}>
          {!paper && <option value="">选择文献</option>}
          {papers.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div className="parallel-tools">
        <div className="toolbar-group">
          <button type="button" className="icon-button" aria-label="上一页" title="上一页" disabled={!pdf || page <= 1}
            onClick={() => navigate(page - 1)}><ChevronLeft /></button>
          <form className="parallel-page-number" onSubmit={submitPage}>
            <input aria-label="页码" inputMode="numeric" disabled={!pdf} value={paper ? pageInput ?? String(page) : ''}
              onChange={(event) => setPageInput(event.target.value.replace(/\D/g, ''))}
              onBlur={() => setPageInput(undefined)} />
            <span>/ {pageCount || '–'}</span>
          </form>
          <button type="button" className="icon-button" aria-label="下一页" title="下一页" disabled={!pdf || page >= pageCount}
            onClick={() => navigate(page + 1)}><ChevronRight /></button>
        </div>
        <div className="toolbar-group">
          <button type="button" className="icon-button" aria-label="缩小" title="缩小" disabled={!pdf || zoom <= .5}
            onClick={() => setZoom(Math.max(.5, zoom - .15))}><Minus /></button>
          <span className="zoom-value" aria-label="缩放比例">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button" aria-label="放大" title="放大" disabled={!pdf || zoom >= 2.5}
            onClick={() => setZoom(Math.min(2.5, zoom + .15))}><Plus /></button>
          <button type="button" className="icon-button" aria-label="适合宽度" title="适合宽度" disabled={!pdf}
            onClick={fit}><Maximize /></button>
        </div>
      </div>
    </div>
    <div className="parallel-scroll" ref={scroll} tabIndex={0} aria-label={`${side}PDF 页面`} role="region">
      {pdf ? <div className="parallel-page"><ReadingPage key={page} pdf={pdf} page={page}
        width={Math.floor(Math.min(760, Math.max(160, available - 24)) * zoom)} /></div> :
        <p className="muted-text parallel-status" role={error ? 'alert' : 'status'}>{error ||
          (paper ? '正在打开 PDF…' : '选择一份文献开始阅读。')}</p>}
    </div>
  </section>
}

export default function ParallelReader({ papers, primary, secondary, onClose }: {
  papers: Paper[]; primary: Paper; secondary?: Paper; onClose: () => void
}) {
  const [left, setLeft] = useState(primary.id)
  const [right, setRight] = useState(secondary?.id ?? papers.find(({ id }) => id !== primary.id)?.id ?? '')

  return <LibraryDialog className="parallel-dialog" title="双文档并排阅读" busy={false} onClose={onClose}>
    <div className="parallel-panes">
      <ReaderPane key={`left-${left}`} side="左侧" papers={papers} paperId={left} onSelect={setLeft} />
      <ReaderPane key={`right-${right}`} side="右侧" papers={papers} paperId={right} onSelect={setRight} />
    </div>
  </LibraryDialog>
}
