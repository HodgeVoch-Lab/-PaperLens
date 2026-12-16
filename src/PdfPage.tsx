import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { highlightInk, isTextMark, marksForSelection } from './annotations'
import TranslatedPage from './TranslatedPage'
import type { PageTranslation } from './types'
import PageMarginNotes, { type PageNoteEditor } from './PageMarginNotes'
import PageTextBoxes from './PageTextBoxes'
import PageDrawings, { drawingAt } from './PageDrawings'
import PageTranslations from './PageTranslations'
import PdfImagePicker from './PdfImagePicker'
import { displayedY, isMarginNote, layoutTranslations, originalY, sourceY, useCardSizes, type Insert } from './page-layout'
import { usePdfPage } from './pdf-hooks'
import { findInText, rectsForHit, relativeRects, selectionContext, type TextTarget } from './pdf'
import { bindPdfMouseSelection } from './pdf-mouse-selection'
import type { DocumentLinkPoint, DocumentLinkSide, DrawingKind, Excerpt, LinkTarget, Note, NoteDraft, PageDrawing, PageLinkMarker, PageMenuRequest, PageRect, TextBoxNote } from './types'

type Props = {
  pdf: PDFDocumentProxy
  paperId: string
  number: number
  width: number
  estimatedRatio: number
  pageTranslation?: PageTranslation
  notes: Note[]
  focusedNote: Note | undefined
  linkMarkers: PageLinkMarker[]
  focusedLink?: LinkTarget
  onFollowLink: (marker: PageLinkMarker) => void
  linkPlacement?: DocumentLinkSide
  onSetLinkPoint: (side: DocumentLinkSide, point: DocumentLinkPoint) => void
  searchHit: TextTarget | undefined
  sampleSelection: boolean
  selectingImages: boolean
  editingTextBoxes: boolean
  drawingTool?: DrawingKind
  onDraw: (shape: PageDrawing) => Promise<boolean>
  textBoxControls?: string
  imageRect: PageRect | undefined
  capturingImage: boolean
  onImageRegion: (rect: PageRect) => void
  onPlaceTextBox: (rect: PageRect, existing?: TextBoxNote) => void
  onMoveTextBox: (note: TextBoxNote, rect: PageRect) => Promise<boolean>
  onEditTranslation: (note: Note) => void
  onSelect: (excerpt: Excerpt) => void
  onLocate: (element: HTMLElement, annotation?: boolean) => void
  onToggleNote: (note: Note) => void
  onToggleNotePreview: (note: Note) => void
  pageNoteEditor?: PageNoteEditor
  onEditPageNote: (expanded: boolean) => void
  onSaveComment: (note: Note, draft: NoteDraft) => Promise<boolean>
  onRemoveNote: (note: Note) => Promise<boolean>
  onRightPress: (event: PointerEvent<HTMLDivElement>, request: PageMenuRequest) => void
  onReady: () => void
}

function sourceRects(rects: DOMRectList | DOMRect[], box: DOMRect, height: number, inserts: Insert[]) {
  const source = new DOMRect(box.x, box.y, box.width, height)
  if (!inserts.length) return relativeRects(rects, source)
  return relativeRects(Array.from(rects, (rect) =>
    new DOMRect(rect.x, box.y + originalY(rect.y - box.y, inserts), rect.width, rect.height)), source)
}

export default function PdfPage({ pdf, paperId, number, width, estimatedRatio, pageTranslation, notes, focusedNote,
  linkMarkers, focusedLink, onFollowLink, linkPlacement, onSetLinkPoint, searchHit, sampleSelection,
  selectingImages, editingTextBoxes, drawingTool, onDraw, textBoxControls, imageRect, capturingImage, onImageRegion, onPlaceTextBox, onMoveTextBox, onSelect, onLocate, onToggleNote, onToggleNotePreview,
  pageNoteEditor, onEditPageNote, onSaveComment, onRemoveNote, onEditTranslation, onRightPress, onReady }: Props) {
  const { page, sheet, canvas, layer, height, scale, rotation, paint, error } = usePdfPage(pdf, number, width, estimatedRatio)
  const painted = paint !== undefined
  const [matchingRects, setMatchingRects] = useState<PageRect[]>([])
  const [sampleRects, setSampleRects] = useState<PageRect[]>([])
  const [translatedTarget, setTranslatedTarget] = useState<PageRect>()
  const [translationHeight, setTranslationHeight] = useState(0)
  const translationTimer = useRef(0)
  const spread = useRef<HTMLDivElement>(null)
  const pageNotes = useMemo(() => notes.filter((note) => note.page === number), [notes, number])
  const textBoxes = useMemo(() => pageNotes.filter((note): note is TextBoxNote =>
    note.kind === 'textbox' && note.rects.length === 1).reverse(), [pageNotes])
  const boxAbove = textBoxes.reduce((space, { rects: [rect] }) => Math.max(space, -rect.y * height), 0)
  const boxBelow = textBoxes.reduce((space, { rects: [rect] }) => Math.max(space, (rect.y + rect.height - 1) * height), 0)
  const marginNotes = useMemo(() => pageNotes.filter(isMarginNote), [pageNotes])
  const drawings = useMemo(() => pageNotes.filter((note) => note.kind === 'drawing' && note.drawing), [pageNotes])
  const translations = useMemo(() => pageNotes.filter((note) => note.kind === 'translation' && note.rects.length), [pageNotes])
  const translationSizes = useCardSizes(sheet, translations)
  const layout = useMemo(() => layoutTranslations(translations, painted ? paint.bounds : [], translationSizes, width, height),
    [translations, painted, paint, translationSizes, width, height])
  const activeInserts = painted ? layout.inserts : []
  const selectionData = useRef({ paint, painted, height, inserts: activeInserts })
  selectionData.current = { paint, painted, height, inserts: activeInserts }
  const callbacks = useRef({ onSelect, onReady, onLocate })
  callbacks.current = { onSelect, onReady, onLocate }

  function readSelection(): Excerpt | undefined {
    const selection = window.getSelection()
    const data = selectionData.current
    const container = layer.current
    const pageBox = sheet.current?.getBoundingClientRect()
    if (!data.painted || !data.paint || !selection?.rangeCount || selection.isCollapsed || !container || !pageBox) return
    const range = selection.getRangeAt(0)
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) return
    const text = selection.toString().replace(/\s+/g, ' ').trim()
    const rects = sourceRects(range.getClientRects(), pageBox, data.height, data.inserts)
    if (!text || !rects.length) return
    return { paperId, page: number, text, rects, ...selectionContext(data.paint.index, data.paint.textLayer.textDivs, range, text) }
  }

  function pagePoint(box: DOMRect, x: number, y: number): DocumentLinkPoint {
    return { paperId, page: number, x: Math.max(0, Math.min(1, (x - box.left) / box.width)),
      y: Math.max(0, Math.min(1, sourceY(y - box.top, activeInserts) / height)) }
  }

  function reportRightPress(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 2) return
    const { clientX: x, clientY: y } = event
    const canMark = !selectingImages && !editingTextBoxes && !drawingTool
    const excerpt = canMark ? readSelection() : undefined
    const box = sheet.current?.getBoundingClientRect()
    const drawing = box && painted ? drawingAt(drawings, x - box.left, y - box.top, box.width, height, activeInserts) : undefined
    const marks = excerpt ? marksForSelection(pageNotes, excerpt) : []
    let linkPoint: DocumentLinkPoint | undefined
    if (box && painted && canMark) {
      linkPoint = pagePoint(box, x, y)
      const { x: localX } = linkPoint
      const localY = originalY(y - box.y, activeInserts) / height
      const containsClick = (rect: PageRect) =>
        localX >= rect.x && localX <= rect.x + rect.width && localY >= rect.y && localY <= rect.y + rect.height
      const withinSelection = excerpt?.rects.some(containsClick)
      if (withinSelection) linkPoint.quote = excerpt?.text.slice(0, 240)
      if (!withinSelection) {
        const hits = pageNotes.filter(isTextMark).filter((note) => note.rects.some(containsClick))
        for (const kind of ['highlight', 'underline'] as const) {
          if (marks.some((mark) => mark.kind === kind)) continue
          const hit = hits.find((mark) => mark.kind === kind)
          if (hit) marks.push(...marksForSelection(pageNotes, hit).filter((mark) => mark.kind === kind))
        }
      }
    }
    onRightPress(event, { page: number, x, y, excerpt, marks, drawing, linkPoint })
  }

  useEffect(() => {
    let timeout = 0
    const capture = () => {
      if (mouseSelection?.dragging) return
      const selected = readSelection()
      if (selected) callbacks.current.onSelect(selected)
    }
    function schedule(delay: number) {
      window.clearTimeout(timeout)
      timeout = window.setTimeout(capture, delay)
    }
    const changed = () => schedule(165)
    const finished = (event: globalThis.PointerEvent) => { if (event.button === 0) schedule(0) }
    const container = layer.current
    const mouseSelection = container && bindPdfMouseSelection(container, () => {
      window.clearTimeout(timeout)
      capture()
    })
    document.addEventListener('selectionchange', changed)
    container?.addEventListener('pointerup', finished)
    return () => {
      document.removeEventListener('selectionchange', changed)
      container?.removeEventListener('pointerup', finished)
      mouseSelection?.destroy()
      window.clearTimeout(timeout)
    }
  }, [paperId, number])

  useLayoutEffect(() => {
    if (!painted) return
    const source = canvas.current
    const pageBox = sheet.current
    const shiftX = rotation === 90 ? 1 : rotation === 270 ? -1 : 0
    const shiftY = rotation === 0 ? 1 : rotation === 180 ? -1 : 0
    paint.textLayer.textDivs.forEach((div, index) => {
      const top = paint.bounds[index].top
      const gap = displayedY(top, layout.inserts) - top
      div.style.translate = gap ? `${shiftX * gap}px ${shiftY * gap}px` : ''
    })
    if (!source || !pageBox || !layout.inserts.length) return
    const density = source.height / height
    const fragments = Array.from(pageBox.querySelectorAll<HTMLCanvasElement>('.pdf-fragment'))
    layout.slices.forEach(({ start, end }, index) => {
      const fragment = fragments[index]
      const firstPixel = Math.round(start * density)
      const pixels = Math.round(end * density) - firstPixel
      if (!fragment || pixels < 1) return
      fragment.width = source.width
      fragment.height = pixels
      fragment.getContext('2d')?.drawImage(source, 0, firstPixel, source.width, pixels, 0, 0, source.width, pixels)
    })
  }, [paint, painted, layout, height, rotation])

  useLayoutEffect(() => {
    if (painted || error) callbacks.current.onReady()
  }, [painted, paint, error])

  useLayoutEffect(() => {
    const box = sheet.current?.getBoundingClientRect()
    if (!painted || !box) return
    const rectsFor = (hit?: TextTarget) => hit ?
      sourceRects(rectsForHit(paint.index, paint.textLayer.textDivs, hit), box, height, layout.inserts) : []
    setMatchingRects(rectsFor(searchHit?.page === number ? searchHit : undefined))
    setSampleRects(rectsFor(sampleSelection ? findInText(paint.index, 'mutual information', number)[0] : undefined))
  }, [number, paint, painted, sampleSelection, searchHit, height, layout])

  useEffect(() => {
    if (!painted) return
    const frame = window.requestAnimationFrame(() => {
      const root = spread.current
      if (!root) return
      const anchored = Array.from(root.querySelectorAll<HTMLElement>('[data-note-target]'))
        .filter((element) => element.dataset.noteTarget === focusedNote?.id)
      const annotation = anchored.find((element) => element.hasAttribute('data-page-card')) ?? anchored[0]
      const target = focusedLink ? root.querySelector<HTMLElement>('[data-link-focused="true"]') ?? sheet.current :
        annotation ?? root.querySelector<HTMLElement>(focusedNote ? '.mark-focused' : '.mark-text-target') ??
          (searchHit?.source ? sheet.current : null)
      if (target) callbacks.current.onLocate(target, Boolean(annotation))
    })
    return () => window.cancelAnimationFrame(frame)
  }, [painted, focusedNote, focusedLink, matchingRects, searchHit, layout, linkMarkers])

  function rectangle(rect: PageRect): CSSProperties {
    return { left: `${rect.x * 100}%`, top: displayedY(rect.y * height, activeInserts),
      width: `${rect.width * 100}%`, height: rect.height * height }
  }

  useEffect(() => () => {
    window.clearTimeout(translationTimer.current)
  }, [])

  function locateTranslation(rect: PageRect) {
    setTranslatedTarget(rect)
    window.clearTimeout(translationTimer.current)
    translationTimer.current = window.setTimeout(() => setTranslatedTarget(undefined), 2200)
    const original = sheet.current?.getBoundingClientRect()
    const scroll = sheet.current?.closest<HTMLElement>('.reader-scroll')
    if (!original || !scroll) return
    const viewport = scroll.getBoundingClientRect()
    const left = original.left + rect.x * width
    const right = left + rect.width * width
    if (right > viewport.left + scroll.clientWidth - 18 || left < viewport.left + 18) {
      scroll.scrollLeft += left - viewport.left - 24
    }
  }

  return (
    <div className="page-spread" ref={spread} style={{ paddingBlockStart: boxAbove, paddingBlockEnd: boxBelow,
      minHeight: pageTranslation ? translationHeight + boxAbove + boxBelow : undefined }}>
    {pageTranslation && <TranslatedPage translation={pageTranslation} width={width} height={height}
      pageHeight={height + (painted ? layout.added : 0)} top={boxAbove}
      position={(y) => displayedY(y, activeInserts)} onLocate={locateTranslation} onHeight={setTranslationHeight}
      page={page} source={canvas} painted={painted} />}
    <div className={`pdf-sheet${activeInserts.length ? ' pdf-with-translations' : ''}`} ref={sheet} aria-label={`PDF 第 ${number} 页`}
      data-rendered={painted || Boolean(error)} onPointerDown={reportRightPress}
      style={{ width, height: height + (painted ? layout.added : 0), '--total-scale-factor': scale * (page?.userUnit ?? 1) } as CSSProperties}>
      <canvas ref={canvas} className="pdf-source" aria-hidden="true" style={{ height }} />
      {activeInserts.length > 0 && layout.slices.map(({ start, end, top }) =>
        <canvas className="pdf-fragment" key={start} aria-hidden="true" style={{ height: end - start, top }} />)}
      <div className="pdf-overlays" aria-hidden="true">
        {pageNotes.filter((note) => note.kind !== 'textbox' && note.kind !== 'drawing').flatMap((note) => note.rects.map((rect, i) =>
          <span key={`${note.id}-${i}`}
            className={`pdf-mark mark-${note.kind}${note.anchorKind === 'image' ? ' mark-comment-image' : ''}${focusedNote?.id === note.id ? ' mark-focused' : ''}`}
            style={note.kind === 'highlight' ? {
              ...rectangle(rect), '--highlight-ink': highlightInk(note.color),
            } as CSSProperties : rectangle(rect)} />))}
        {sampleSelection && sampleRects.map((rect, i) => <span className="pdf-mark mark-selection" key={i} style={rectangle(rect)} />)}
        {matchingRects.map((rect, i) =>
          <span className={`pdf-mark mark-text-target ${searchHit?.source === 'outline' ? 'mark-outline' : 'mark-search'}`} key={i} style={rectangle(rect)} />)}
        {translatedTarget && <span className="pdf-mark mark-text-target mark-translation-target" style={rectangle(translatedTarget)} />}
      </div>
      <div className="textLayer" ref={layer} />
      {painted && linkMarkers.length > 0 && <div className="pdf-link-points">
        {linkMarkers.map((marker) => {
          const { link, side, point } = marker
          const label = `${side === 'start' ? '起点' : '终点'} · ${link.name}`
          return <button type="button" key={`${link.id}-${side}`} className="pdf-link-point"
            data-link-side={side} data-link-pending={!link.end}
            data-link-focused={focusedLink?.id === link.id && focusedLink.side === side}
            disabled={selectingImages || editingTextBoxes || Boolean(drawingTool)}
            aria-label={label} title={`${label} · ${!link.end ? '待设置终点' : side === 'start' ? '跳到终点' : '返回起点'}`}
            style={{ left: `clamp(10px, ${point.x * 100}%, calc(100% - 10px))`, top: displayedY(point.y * height, activeInserts) }}
            onClick={() => onFollowLink(marker)} />
        })}
      </div>}
      {painted && (drawingTool || drawings.length > 0) && <PageDrawings key={drawingTool ?? 'view'} tool={drawingTool} notes={drawings}
        height={height} width={width} inserts={activeInserts} focusedId={focusedNote?.id} onSave={onDraw} />}
      <PageTranslations cards={layout.cards} visible={painted} onEdit={onEditTranslation} />
      {painted && (editingTextBoxes || textBoxes.length > 0) && <PageTextBoxes key={editingTextBoxes ? 'edit' : textBoxControls ?? 'read'}
        active={editingTextBoxes} height={height} width={width} inserts={activeInserts} notes={textBoxes}
        controlsId={textBoxControls} focusedId={focusedNote?.id} onPlace={onPlaceTextBox} onMove={onMoveTextBox} />}
      {painted && (selectingImages || imageRect) && <PdfImagePicker key={selectingImages ? 'active' : 'preview'}
        active={selectingImages} pending={capturingImage} height={height} inserts={activeInserts}
        selected={imageRect} onSelect={onImageRegion} />}
      {painted && linkPlacement && <button className="pdf-link-placement" type="button"
        aria-label={`在第 ${number} 页放置链接${linkPlacement === 'start' ? '起点' : '终点'}`}
        onClick={(event) => {
          const box = sheet.current?.getBoundingClientRect()
          if (!box) return
          const hasCoordinates = event.detail || event.clientX || event.clientY
          const x = hasCoordinates ? event.clientX : box.left + box.width / 2
          const y = hasCoordinates ? event.clientY : box.top + box.height / 2
          onSetLinkPoint(linkPlacement, pagePoint(box, x, y))
        }} />}
      {error ? <div className="pdf-status error" role="alert">{error}</div> :
        !painted && <div className="pdf-status" role="status">正在渲染 PDF…</div>}
    </div>
    <PageMarginNotes notes={marginNotes} page={number} pageHeight={height + (painted ? layout.added : 0)}
      editor={pageNoteEditor} onToggle={onToggleNote} onTogglePreview={onToggleNotePreview} onEditPage={onEditPageNote}
      onSaveComment={onSaveComment} onRemoveNote={onRemoveNote}
      anchorY={(note) => displayedY(Math.min(...note.rects.map((rect) => rect.y)) * height, activeInserts)} />
    </div>
  )
}
