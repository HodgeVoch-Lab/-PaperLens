import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent, type PointerEvent } from 'react'
import { ArrowDown, ArrowLeftRight, ArrowUp, ArrowUpRight, BookOpen, ChevronDown, ChevronUp, Circle, FileText, Languages, Link2, ListTree, Maximize, Minus, NotebookPen, Plus, RotateCcw, ScanLine, Search, Shapes, Square, SquareDashedMousePointer, TextCursor, Type, Upload, X } from 'lucide-react'
import { noteMarkerWidth } from './PageMarginNotes'
import ReaderPageSlot from './ReaderPageSlot'
import ReaderOutline from './ReaderOutline'
import ReaderContextMenu, { type ReaderAction } from './ReaderContextMenu'
import AnnotationTextDialog from './AnnotationTextDialog'
import { drawingNames } from './PageDrawings'
import { renderImageRegion } from './image-crop'
import { usePdfDocument } from './pdf-hooks'
import { readerTopInset } from './page-layout'
import { searchPdf, type SearchHit, type TextTarget } from './pdf'
import { newId } from './storage'
import type { DocumentLink, DocumentLinkPoint, DocumentLinkSide, DrawingKind, Excerpt, HighlightColor, ImageRegion, ImageSelection, MarkKind, Note, NoteDraft, PageDrawing, PageJump, PageLinkMarker, PageMenuRequest, PageRect, Paper, PaperOutline, ReadingStatus, TextBoxNote, TextBoxTarget, TextMark } from './types'
import { useContinuousReader } from './useContinuousReader'
import { usePageTranslation } from './usePageTranslation'
import type { AcademicTerm } from './types'

const noNotes: Note[] = []
const noLinks: PageLinkMarker[] = []
const rightDragThreshold = 6
const drawingTools = { arrow: ArrowUpRight, rectangle: Square, ellipse: Circle }
const contextMenuDelay = 480

type RightPress = {
  pointerId: number
  request: PageMenuRequest
  x: number
  y: number
  left: number
  top: number
  timer: number
  dragging: boolean
  menuOpened: boolean
}

type OpenMenu = { request: PageMenuRequest; left: number; top: number }

function allowsPageGesture(target: EventTarget | null) {
  return target instanceof Element && !target.closest('.page-notes, .page-translation, button, input, textarea, select, a')
}

function textBoxHit(viewport: HTMLElement, x: number, y: number) {
  const containsPoint = (rect: DOMRect) => rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom
  const range = document.createRange()
  for (const box of [...viewport.querySelectorAll('.page-textbox-content')].reverse()) {
    if (!containsPoint(box.getBoundingClientRect())) continue
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    while (node) {
      range.selectNodeContents(node)
      if ([...range.getClientRects()].some(containsPoint)) return box.closest<HTMLElement>('[data-note-target]')?.dataset.noteTarget
      node = walker.nextNode()
    }
  }
}

type Props = {
  paper: Paper | undefined
  status: ReadingStatus | undefined
  academicTerms: AcademicTerm[]
  notes: Note[]
  links: PageLinkMarker[]
  pendingLink: DocumentLink | undefined
  linkPlacement?: DocumentLinkSide
  onCancelLinkPlacement: () => void
  onSetLinkPoint: (side: DocumentLinkSide, point: DocumentLinkPoint) => void
  onFollowLink: (marker: PageLinkMarker) => void
  onManageLinks: () => void
  excerpt: Excerpt | undefined
  imageSelection: ImageSelection | undefined
  sampleSelection: boolean
  resizingPanels: boolean
  focusedNote: Note | undefined
  jump: PageJump | undefined
  onChange: (changes: Partial<Paper>) => void
  onSelect: (excerpt: Excerpt) => void
  onSelectImage: (selection: ImageSelection) => void
  onDismissSample: () => void
  onToggleNote: (note: Note) => void
  onToggleNotePreview: (note: Note) => void
  onSavePageNote: (page: number, draft: NoteDraft, base: NoteDraft | undefined, expanded: boolean) => Promise<boolean>
  onSaveComment: (note: Note, draft: NoteDraft) => Promise<boolean>
  onSaveTextBox: (target: TextBoxTarget, draft: NoteDraft) => Promise<string | undefined>
  onMoveTextBox: (note: TextBoxNote, rect: PageRect) => Promise<boolean>
  onSaveDrawing: (page: number, shape: PageDrawing) => Promise<boolean>
  onRemoveNote: (note: Note) => Promise<boolean>
  onEditTranslation: (note: Note) => void
  onImport: () => void
  onOpenTools: () => void
  onOpenAiSettings: () => void
  onSaveOutline: (outline: PaperOutline) => Promise<void>
  onSelectionAction: (action: ReaderAction, excerpt: Excerpt) => void
  onMark: (kind: MarkKind, marks: TextMark[], excerpt?: Excerpt, color?: HighlightColor) => void
  highlightColor: HighlightColor
}

export default function Reader({ paper, status, academicTerms, notes, links, pendingLink, linkPlacement, onCancelLinkPlacement, onSetLinkPoint, onFollowLink, onManageLinks,
  excerpt, imageSelection, sampleSelection, resizingPanels, focusedNote, jump,
  onChange, onSelect, onSelectImage, onDismissSample, onToggleNote, onToggleNotePreview, onSavePageNote, onSaveComment, onImport, onOpenTools, onOpenAiSettings, onSaveOutline,
  onSelectionAction, onSaveTextBox, onMoveTextBox, onSaveDrawing, onRemoveNote, onEditTranslation, onMark, highlightColor }: Props) {
  const { pdf, error } = usePdfDocument(paper?.id)
  const [available, setAvailable] = useState(620)
  const [readerHeight, setReaderHeight] = useState(720)
  const [pageInput, setPageInput] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [outlineOpen, setOutlineOpen] = useState(false)
  const [interaction, setInteraction] = useState<'text' | 'image' | 'textbox' | DrawingKind>('text')
  const [drawingMenuOpen, setDrawingMenuOpen] = useState(false)
  const [textBoxTarget, setTextBoxTarget] = useState<TextBoxTarget>()
  const [textBoxControls, setTextBoxControls] = useState<string>()
  const [imageCapture, setImageCapture] = useState<ImageRegion>()
  const [imageCaptureError, setImageCaptureError] = useState('')
  const [pageEditor, setPageEditor] = useState<{ page: number; focusRequest: object; expanded: boolean; reveal: boolean }>()
  const [pageDrafts, setPageDrafts] = useState<Record<number, { content: NoteDraft; base?: NoteDraft }>>({})
  const [savingPageNote, setSavingPageNote] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [hitIndex, setHitIndex] = useState(-1)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const [activeHit, setActiveHit] = useState<TextTarget>()
  const [menu, setMenu] = useState<OpenMenu>()
  const [panning, setPanning] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const rightPress = useRef<RightPress | undefined>(undefined)
  const lastDragRelease = useRef<{ x: number; y: number; time: number } | undefined>(undefined)
  const stack = useRef<HTMLDivElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const outlineButton = useRef<HTMLButtonElement>(null)
  const cropRequest = useRef<AbortController>(undefined)
  const selectingImages = interaction === 'image'
  const editingTextBoxes = interaction === 'textbox'
  const drawingTool = interaction === 'arrow' || interaction === 'rectangle' || interaction === 'ellipse' ? interaction : undefined
  const paperId = paper?.id
  const pageCount = pdf?.numPages ?? paper?.pageCount ?? 0
  const reader = useContinuousReader({ viewport, stack, paper, pageCount, loaded: Boolean(pdf), jump, focusedNote, onChange })
  const { page, scale } = reader
  const pageTranslation = usePageTranslation(paperId, pdf, status, academicTerms, onOpenAiSettings)
  const scrollToTranslation = useRef<{ page: number; translation: boolean }>(undefined)
  const currentPage = useRef(page)
  const previousTranslationPage = useRef(page)
  currentPage.current = page
  const hasTranslation = pageTranslation.visible.has(page)

  useLayoutEffect(() => {
    const target = scrollToTranslation.current
    const container = viewport.current
    const changedPage = previousTranslationPage.current !== page
    previousTranslationPage.current = page
    scrollToTranslation.current = undefined
    if (!container || (!target && (!changedPage || hasTranslation || !pageTranslation.visible.size))) return
    if (target && target.page !== page) return
    const row = stack.current?.children.item(page - 1)
    const item = row?.querySelector(target?.translation ? '.translated-page' : '.pdf-sheet, .page-placeholder')
    if (!item) return
    const offset = item.getBoundingClientRect().left - container.getBoundingClientRect().left
    if (target || offset > container.clientWidth * .55) container.scrollLeft += offset - 12
  }, [page, pageTranslation.visible])

  async function showPageTranslation(force = false) {
    if (hasTranslation && !force) {
      scrollToTranslation.current = { page, translation: false }
      pageTranslation.show(page, false)
      return
    }
    if ((!force && pageTranslation.stored.has(page)) || await pageTranslation.translate(page)) {
      if (currentPage.current === page) scrollToTranslation.current = { page, translation: true }
      pageTranslation.show(page, true)
    }
  }
  const notesByPage = useMemo(() => {
    const byPage = new Map<number, Note[]>()
    for (const note of notes) {
      const items = byPage.get(note.page)
      if (items) items.push(note)
      else byPage.set(note.page, [note])
    }
    return byPage
  }, [notes])
  const pages = useMemo(() => Array.from({ length: pageCount }, (_, index) => index + 1), [pageCount])
  const linksByPage = useMemo(() => {
    const byPage = new Map<number, PageLinkMarker[]>()
    for (const marker of links) {
      const existing = byPage.get(marker.point.page)
      if (existing) existing.push(marker)
      else byPage.set(marker.point.page, [marker])
    }
    return byPage
  }, [links])

  useEffect(() => {
    if (!viewport.current || resizingPanels) return
    const element = viewport.current
    function measure() {
      setAvailable(element.clientWidth)
      setReaderHeight(element.clientHeight - readerTopInset(element))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [resizingPanels])

  useEffect(() => {
    setPageInput(String(page))
  }, [page])

  useEffect(() => {
    if (!searchOpen) return
    searchInput.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    if (!paperId) return
    const toggleSearch = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setSearchOpen(true)
        searchInput.current?.focus()
      }
    }
    window.addEventListener('keydown', toggleSearch)
    return () => window.removeEventListener('keydown', toggleSearch)
  }, [paperId])

  useEffect(() => {
    if (!pdf || !query.trim() || !searchOpen) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void searchPdf(pdf, query, controller.signal).then((found) => {
        if (!controller.signal.aborted) {
          setHits(found)
          setSearching(false)
        }
      }, () => {
        if (!controller.signal.aborted) {
          setSearchError(true)
          setSearching(false)
        }
      })
    }, 160)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [pdf, query, searchOpen])

  useLayoutEffect(() => {
    if (focusedNote) setActiveHit(undefined)
    if (focusedNote?.kind === 'textbox') setTextBoxControls(focusedNote.id)
  }, [focusedNote])

  useLayoutEffect(() => {
    if (jump) setActiveHit(jump.text ? { ...jump.text, page: jump.page, source: 'external' } : undefined)
  }, [jump])

  useEffect(() => () => cropRequest.current?.abort(), [])

  useEffect(() => {
    if (interaction === 'text' && !textBoxControls && !drawingMenuOpen && !linkPlacement) return
    function exit(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return
      if (linkPlacement) {
        onCancelLinkPlacement()
        return
      }
      cropRequest.current?.abort()
      setImageCapture(undefined)
      setImageCaptureError('')
      setInteraction('text')
      setTextBoxControls(undefined)
      setDrawingMenuOpen(false)
    }
    window.addEventListener('keydown', exit)
    return () => window.removeEventListener('keydown', exit)
  }, [interaction, textBoxControls, drawingMenuOpen, linkPlacement, onCancelLinkPlacement])

  useEffect(() => {
    const scroller = viewport.current
    if (!pdf || !scroller) return
    const suppressNativeMenu = (event: globalThis.MouseEvent) => {
      if ('pointerType' in event && event.pointerType === 'touch') return
      const release = lastDragRelease.current
      const justReleased = event.button === 2 && release && performance.now() - release.time < 300 &&
        Math.hypot(event.clientX - release.x, event.clientY - release.y) < rightDragThreshold
      if (rightPress.current || justReleased ||
        (event.target instanceof Node && scroller.contains(event.target) && allowsPageGesture(event.target))) {
        event.preventDefault()
      }
    }
    const cancelPress = () => {
      const press = rightPress.current
      if (!press) return
      rightPress.current = undefined
      window.clearTimeout(press.timer)
      if (scroller.hasPointerCapture(press.pointerId)) scroller.releasePointerCapture(press.pointerId)
      if (press.menuOpened) setMenu(undefined)
      setPanning(false)
    }
    document.addEventListener('contextmenu', suppressNativeMenu, true)
    window.addEventListener('pointermove', panRightPress, true)
    window.addEventListener('pointerup', finishRightPress, true)
    window.addEventListener('pointercancel', finishRightPress, true)
    window.addEventListener('blur', cancelPress)
    return () => {
      document.removeEventListener('contextmenu', suppressNativeMenu, true)
      window.removeEventListener('pointermove', panRightPress, true)
      window.removeEventListener('pointerup', finishRightPress, true)
      window.removeEventListener('pointercancel', finishRightPress, true)
      window.removeEventListener('blur', cancelPress)
      cancelPress()
    }
  }, [pdf])

  function openMenu(press: RightPress) {
    const scroller = viewport.current
    if (scroller) setMenu({ request: press.request, left: scroller.scrollLeft, top: scroller.scrollTop })
  }

  function startRightPress(event: PointerEvent<HTMLDivElement>, request?: PageMenuRequest) {
    const scroller = viewport.current
    if (event.button !== 2 || event.pointerType === 'touch' || !scroller || !pdf || rightPress.current ||
      !allowsPageGesture(event.target)) return
    event.preventDefault()
    lastDragRelease.current = undefined
    const press: RightPress = {
      pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      left: scroller.scrollLeft, top: scroller.scrollTop, dragging: false, menuOpened: false, timer: 0,
      request: request ?? { page, x: event.clientX, y: event.clientY },
    }
    rightPress.current = press
    scroller.setPointerCapture(event.pointerId)
    setMenu(undefined)
    press.timer = window.setTimeout(() => {
      press.menuOpened = true
      openMenu(press)
    }, contextMenuDelay)
  }

  function panRightPress(event: globalThis.PointerEvent) {
    const press = rightPress.current
    const scroller = viewport.current
    if (!press || !scroller || press.pointerId !== event.pointerId) return
    if ((event.buttons & 2) === 0) {
      finishRightPress(event)
      if (scroller.hasPointerCapture(press.pointerId)) scroller.releasePointerCapture(press.pointerId)
      return
    }
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.dragging) {
      if (Math.hypot(dx, dy) < rightDragThreshold) return
      press.dragging = true
      window.clearTimeout(press.timer)
      reader.interruptNavigation()
      setMenu(undefined)
      setPanning(true)
    }
    // Retain fractional positions across move events and clamp at the scroll edges.
    press.left = Math.max(0, Math.min(scroller.scrollWidth - scroller.clientWidth, press.left - dx))
    press.top = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, press.top - dy))
    scroller.scrollTo(press.left, press.top)
    press.x = event.clientX
    press.y = event.clientY
  }

  function finishRightPress(event: globalThis.PointerEvent) {
    const press = rightPress.current
    if (!press || press.pointerId !== event.pointerId) return
    rightPress.current = undefined
    window.clearTimeout(press.timer)
    if (press.dragging) {
      lastDragRelease.current = { x: event.clientX, y: event.clientY, time: performance.now() }
      setPanning(false)
    } else if (event.type === 'pointerup' && event.button === 2 && !press.menuOpened) {
      openMenu(press)
    }
  }

  function changeQuery(next: string) {
    reader.cancelAnchor('search')
    setQuery(next)
    setHits([])
    setHitIndex(-1)
    setActiveHit(undefined)
    setSearchError(false)
    setSearching(Boolean(next.trim()))
  }

  function navigateSearch(index: number) {
    if (!hits.length) return
    const next = (index + hits.length) % hits.length
    setHitIndex(next)
    setActiveHit({ ...hits[next] })
    reader.navigate(hits[next].page, 'search')
  }

  function closeOutline() {
    setOutlineOpen(false)
    outlineButton.current?.focus({ preventScroll: true })
  }

  async function captureImage(region: ImageRegion) {
    if (!pdf || !paperId || !selectingImages) return
    cropRequest.current?.abort()
    const controller = new AbortController()
    cropRequest.current = controller
    setImageCapture(region)
    setImageCaptureError('')
    try {
      const image = await renderImageRegion(pdf, region, scale, controller.signal)
      if (!controller.signal.aborted) onSelectImage({ ...region, id: newId(), paperId, image })
    } catch {
      if (!controller.signal.aborted) setImageCaptureError('无法截取图片，请缩小选区后重试。')
    } finally {
      if (cropRequest.current === controller) {
        cropRequest.current = undefined
        if (!controller.signal.aborted) setImageCapture(undefined)
      }
    }
  }

  function toggleTool(tool: 'image' | 'textbox' | DrawingKind) {
    cropRequest.current?.abort()
    setImageCapture(undefined)
    setImageCaptureError('')
    setMenu(undefined)
    setTextBoxControls(undefined)
    setDrawingMenuOpen(false)
    setInteraction(interaction === tool ? 'text' : tool)
    if (interaction !== tool) window.getSelection()?.removeAllRanges()
  }

  function editPageNote(number: number, { expanded, reveal = true }: { expanded?: boolean; reveal?: boolean } = {}) {
    if (savingPageNote) return
    const stored = notesByPage.get(number)?.find((note) => note.kind === 'page-note')
    setPageDrafts((drafts) => Object.hasOwn(drafts, number) ? drafts : {
      ...drafts, [number]: { content: { body: stored?.body ?? '', richText: stored?.richText }, base: stored },
    })
    setPageEditor((current) => ({ page: number, focusRequest: {}, reveal,
      expanded: expanded ?? (current?.page === number ? current.expanded : Boolean(stored?.previewExpanded)) }))
  }

  function closePageEditor(number: number) {
    setPageEditor((editor) => editor?.page === number ? undefined : editor)
  }

  function discardPageDraft(number: number) {
    closePageEditor(number)
    setPageDrafts((drafts) => {
      const next = { ...drafts }
      delete next[number]
      return next
    })
  }

  async function submitPageNote(number: number) {
    const entry = pageDrafts[number]
    const body = entry?.content.body.trim()
    if (!body || savingPageNote) return
    setSavingPageNote(true)
    try {
      if (await onSavePageNote(number, { ...entry.content, body }, entry.base, Boolean(pageEditor?.expanded))) discardPageDraft(number)
    } finally {
      setSavingPageNote(false)
    }
  }

  const width = Math.floor(Math.min(680, Math.max(180, available - (available < 590 ? 24 : 60) - noteMarkerWidth)) * scale)
  const leftSpace = notes.reduce((space, note) => note.kind === 'textbox' && note.rects[0] ? Math.max(space, -note.rects[0].x * width) : space, 0)
  const noteSpaceClass = notes.some((note) => note.kind === 'comment' && note.rects.length && !note.collapsed) ? ' stack-with-open-notes' : ''
  const selectionTools = excerpt && !sampleSelection && !focusedNote && interaction === 'text'
  const framedRegion = imageCapture ?? imageSelection
  const stackStyle = { '--paper-width': `${width}px`, '--reader-height': `${readerHeight}px`, '--note-reader-width': `${available}px`,
    '--page-translation-space': pageTranslation.visible.size ? `${width + 14 + Math.ceil(leftSpace)}px` : '0px',
    '--textbox-left-space': pageTranslation.visible.size ? '0px' : `${leftSpace}px` } as CSSProperties

  function editBoxAtPointer(event: MouseEvent<HTMLDivElement>) {
    if (interaction !== 'text' || !allowsPageGesture(event.target)) return
    const id = textBoxHit(event.currentTarget, event.clientX, event.clientY)
    if (!id) return
    const note = notes.find((item): item is TextBoxNote => item.id === id && item.kind === 'textbox' && item.rects.length === 1)
    if (!note) return
    event.preventDefault()
    event.stopPropagation()
    window.getSelection()?.removeAllRanges()
    setTextBoxTarget({ page: note.page, rect: note.rects[0], existing: note })
  }

  return (
    <main className="reader" aria-label="PDF 阅读区">
      <div className="reader-toolbar">
        <div className="toolbar-group">
          <button className="icon-button" aria-label="上一页" title="上一页" disabled={!pdf || page <= 1} onClick={() => reader.navigate(page - 1)}><ChevronUp /></button>
          <form className="page-number" onSubmit={(event: FormEvent) => { event.preventDefault(); reader.navigate(Number(pageInput)) }}>
            <input aria-label="页码" value={paper ? pageInput : ''} disabled={!pdf} inputMode="numeric"
              onBlur={() => setPageInput(String(page))} onChange={(event) => setPageInput(event.target.value.replace(/\D/g, ''))} />
            <span className="page-count">/ {pageCount || '–'}</span>
          </form>
          <button className="icon-button" aria-label="下一页" title="下一页" disabled={!pdf || page >= pageCount} onClick={() => reader.navigate(page + 1)}><ChevronDown /></button>
        </div>
        <div className="toolbar-divider" />
        <div className="toolbar-group">
          <button className="icon-button" aria-label="缩小" title="缩小 (Ctrl/⌘ + 滚轮)" disabled={!pdf || scale <= .5} onClick={() => reader.zoom(scale - .15)}><Minus /></button>
          <span className="zoom-value" aria-label="缩放比例">{Math.round(scale * 100)}%</span>
          <button className="icon-button" aria-label="放大" title="放大 (Ctrl/⌘ + 滚轮)" disabled={!pdf || scale >= 2.5} onClick={() => reader.zoom(scale + .15)}><Plus /></button>
          <button className="icon-button fit-button" aria-label="适合宽度" title="适合宽度" disabled={!pdf}
            onClick={() => reader.zoom(1, undefined, false, true)}><Maximize /></button>
        </div>
        <div className="toolbar-end">
          <button className={`search-button image-select-button${selectingImages ? ' active' : ''}`} type="button"
            aria-label="框选图片" aria-pressed={selectingImages} title={selectingImages ? '返回光标选字 (Esc)' : '框选图片上的文字'}
            disabled={!pdf} onClick={() => toggleTool('image')}>
            {selectingImages ? <TextCursor size={17} /> : <ScanLine size={17} />}<span>{selectingImages ? '返回划词' : '框选图片'}</span>
          </button>
          <button className={`search-button textbox-tool${editingTextBoxes ? ' active' : ''}`} type="button"
            aria-label="文本框" aria-pressed={editingTextBoxes} title={editingTextBoxes ? '退出文本框模式 (Esc)' : '在页面上插入或编辑文本框'}
            disabled={!pdf} onClick={() => toggleTool('textbox')}>
            {editingTextBoxes ? <SquareDashedMousePointer size={17} /> : <Type size={17} />}<span>文本框</span>
          </button>
          <div className="drawing-tool-wrap">
            <button className={`search-button drawing-tool${drawingTool || drawingMenuOpen ? ' active' : ''}`} type="button"
              aria-label="绘制图形" title={drawingTool ? `结束绘制${drawingNames[drawingTool]}` : '绘制图形'}
              aria-expanded={drawingMenuOpen} aria-pressed={Boolean(drawingTool)} disabled={!pdf}
              onClick={() => drawingTool ? toggleTool(drawingTool) : setDrawingMenuOpen(!drawingMenuOpen)}>
              <Shapes size={17} />
            </button>
            {drawingMenuOpen && <div className="drawing-menu" role="group" aria-label="图形工具">
              {(Object.keys(drawingTools) as DrawingKind[]).map((kind) => {
                const Icon = drawingTools[kind]
                return <button key={kind} type="button" className="light-button" onClick={() => toggleTool(kind)}>
                  <Icon size={16} />{drawingNames[kind]}
                </button>
              })}
            </div>}
          </div>
          <button className={`search-button outline-button${outlineOpen ? ' active' : ''}`} ref={outlineButton} type="button"
            aria-label="文献大纲" title="文献大纲" aria-controls="reader-outline" aria-expanded={outlineOpen} disabled={!pdf}
            onClick={() => {
              if (!outlineOpen && searchOpen) { setSearchOpen(false); changeQuery('') }
              setOutlineOpen(!outlineOpen)
            }}>
            <ListTree size={17} /><span>大纲</span>
          </button>
          <button className={`search-button${searchOpen ? ' active' : ''}`} type="button" aria-label="全文搜索" title="全文搜索 (Ctrl/⌘ F)" aria-expanded={searchOpen} disabled={!pdf}
            onClick={() => { setSearchOpen(!searchOpen); if (searchOpen) changeQuery('') }}>
            <Search size={17} /><span>全文搜索</span>
          </button>
        </div>
        {searchOpen && (
          <div className="search-popover">
            <form className="search-controls" onSubmit={(event) => { event.preventDefault(); navigateSearch(hitIndex + 1) }}>
              <label className="search-input"><Search size={16} /><input ref={searchInput} aria-label="搜索 PDF 全文" placeholder="搜索 PDF 全文" value={query}
                onChange={(event) => changeQuery(event.target.value)} onKeyDown={(event) => {
                  if (event.key === 'Escape') { setSearchOpen(false); changeQuery('') }
                }} /></label>
              <button type="button" className="icon-button" aria-label="上一个匹配" onClick={() => navigateSearch(hitIndex < 0 ? hits.length - 1 : hitIndex - 1)} disabled={!hits.length}><ArrowUp /></button>
              <button type="submit" className="icon-button" aria-label="下一个匹配" disabled={!hits.length}><ArrowDown /></button>
              <button type="button" className="icon-button" aria-label="关闭搜索" onClick={() => { setSearchOpen(false); changeQuery('') }}><X /></button>
            </form>
            {query.trim() && <div className="search-summary" role="status">{searchError ? '无法读取全文索引' : searching ? '正在搜索…' : hits.length ? `${hitIndex >= 0 ? `${hitIndex + 1} / ` : ''}${hits.length} 处匹配` : '未找到匹配项'}</div>}
            {!!hits.length && <ul className="search-results">
              {hits.slice(0, 100).map((hit, index) => <li key={`${hit.page}-${hit.start}`}>
                <button className={index === hitIndex ? 'found' : ''} onClick={() => navigateSearch(index)}><strong>第 {hit.page} 页</strong><span>{hit.snippet}</span></button>
              </li>)}
              {hits.length > 100 && <li className="search-summary">可用上一处、下一处浏览全部匹配</li>}
            </ul>}
          </div>
        )}
        {pdf && <ReaderOutline pdf={pdf} outline={paper?.outline} status={status} open={outlineOpen} anchor={outlineButton}
          height={readerHeight} target={activeHit} onClose={closeOutline} onSave={onSaveOutline} onOpenAiSettings={onOpenAiSettings}
          onSelect={(section) => {
            setActiveHit({ page: section.page, start: section.start, length: section.length, source: 'outline' })
            reader.navigate(section.page, 'search')
          }} />}
      </div>
      <div className={`reader-scroll${panning ? ' is-panning' : ''}`} ref={viewport}
        onDoubleClickCapture={editBoxAtPointer}
        onPointerDown={(event) => {
          if (textBoxControls && event.target instanceof Element && !event.target.closest('.textbox-actions')) setTextBoxControls(undefined)
          startRightPress(event)
        }}
        onClick={(event) => {
          if (sampleSelection && allowsPageGesture(event.target) && window.getSelection()?.isCollapsed) onDismissSample()
        }}
        onScroll={(event) => {
          reader.onScroll()
          const scroller = event.currentTarget
          if (menu && (scroller.scrollLeft !== menu.left || scroller.scrollTop !== menu.top)) setMenu(undefined)
        }} tabIndex={0} role="region" aria-label="可滚动阅读页">
        {!paper ? <div className="reader-empty">
          <div className="empty-icon"><BookOpen size={30} strokeWidth={1.5} /></div>
          <h2>导入一份文献</h2><p>把论文、教材或演示文稿加入文献库，开始精读。</p>
          <button className="dark-button" onClick={onImport}><Upload size={17} />导入 PDF / PPT</button>
        </div> : error ? <div className="reader-empty"><FileText size={30} /><p role="alert">{error}</p></div> :
          pdf ? <div className={`page-stack${noteSpaceClass}`}
            ref={stack} style={stackStyle}>
            {pages.map((number) =>
              <ReaderPageSlot key={number} visible={number >= reader.range.first && number <= reader.range.last}
                pdf={pdf} paperId={paper.id} number={number} width={width} notes={notesByPage.get(number) ?? noNotes}
                pageTranslation={pageTranslation.visible.has(number) ? pageTranslation.stored.get(number) : undefined}
                focusedNote={!activeHit && focusedNote?.page === number ? focusedNote : undefined}
                linkMarkers={linksByPage.get(number) ?? noLinks}
                focusedLink={jump?.page === number ? jump.link : undefined}
                onFollowLink={onFollowLink}
                linkPlacement={linkPlacement}
                onSetLinkPoint={onSetLinkPoint}
                searchHit={activeHit?.page === number ? activeHit : undefined}
                sampleSelection={sampleSelection && number === 1}
                selectingImages={selectingImages}
                editingTextBoxes={editingTextBoxes}
                drawingTool={drawingTool} onDraw={(shape) => onSaveDrawing(number, shape)}
                textBoxControls={interaction === 'text' && textBoxControls && notesByPage.get(number)?.some((note) => note.id === textBoxControls) ? textBoxControls : undefined}
                imageRect={framedRegion?.page === number ? framedRegion.rect : undefined}
                capturingImage={imageCapture?.page === number}
                onImageRegion={(rect) => void captureImage({ page: number, rect })}
                onPlaceTextBox={(rect, existing) => {
                  setTextBoxTarget({ page: number, rect, existing })
                  setInteraction('text')
                }}
                onMoveTextBox={onMoveTextBox}
                pageNoteEditor={pageEditor?.page === number ? {
                  focusRequest: pageEditor.focusRequest, expanded: pageEditor.expanded, reveal: pageEditor.reveal,
                  draft: pageDrafts[number]?.content ?? { body: '' }, saving: savingPageNote,
                  onToggleSize: () => setPageEditor((current) => current?.page === number ? {
                    ...current, expanded: !current.expanded, focusRequest: {}, reveal: false,
                  } : current),
                  onChange: (content) => setPageDrafts((drafts) => drafts[number] ? {
                    ...drafts, [number]: { ...drafts[number], content },
                  } : drafts),
                  onCancel: () => discardPageDraft(number), onSave: () => void submitPageNote(number),
                  onCollapse: () => closePageEditor(number),
                } : undefined}
                onEditPageNote={(expanded) => editPageNote(number, { expanded, reveal: false })}
                onSaveComment={onSaveComment} onRemoveNote={onRemoveNote}
                onEditTranslation={onEditTranslation}
                onSelect={onSelect} onLocate={(element, annotation) => reader.locate(number, element, annotation)}
                onToggleNote={onToggleNote} onToggleNotePreview={onToggleNotePreview}
                onReady={() => reader.onPageReady(number)} onRightPress={startRightPress} />)}
          </div> : <div className="reader-empty" role="status">正在打开 PDF…</div>}
      </div>
      {menu && <ReaderContextMenu request={menu.request} onClose={() => setMenu(undefined)} onAction={onSelectionAction}
        pendingLink={Boolean(pendingLink)} onSetLinkPoint={onSetLinkPoint}
        onMark={onMark} highlightColor={highlightColor} onPageNote={editPageNote} onRemoveDrawing={(drawing) => void onRemoveNote(drawing)}
        onZoom={(action) => {
          const box = viewport.current?.getBoundingClientRect()
          const origin = box ? { x: menu.request.x - box.left, y: menu.request.y - box.top } : undefined
          reader.zoom(action === 'fit' ? 1 : scale + (action === 'in' ? .15 : -.15), origin, false, action === 'fit')
        }} />}
      {selectionTools && <button className="mobile-selection dark-button" onClick={onOpenTools}><BookOpen size={16} />查看选区</button>}
      {textBoxTarget && <AnnotationTextDialog kind="textbox" page={textBoxTarget.page} initial={textBoxTarget.existing}
        onSave={async (draft) => {
          const id = await onSaveTextBox(textBoxTarget, draft)
          if (id) setTextBoxControls(id)
          return Boolean(id)
        }}
        onDelete={textBoxTarget.existing ? () => onRemoveNote(textBoxTarget.existing!) : undefined}
        onClose={() => setTextBoxTarget(undefined)} />}
      <footer className="reader-footer"><span><FileText size={14} />{paper ? `第 ${page} 页，共 ${pageCount} 页` : '尚未选择文献'}</span>
        {pageTranslation.message?.page === page && <span className="page-translation-error" role="alert">{pageTranslation.message.text}</span>}
        <span className="reader-footer-actions">
          {linkPlacement ? <button type="button" className="footer-page-note"
            title="点按 PDF 页面放置圆点，点击这里取消" onClick={onCancelLinkPlacement}>
            <X size={14} />取消放置{linkPlacement === 'start' ? '起点' : '终点'}
          </button> : selectingImages ? <span className="image-selection-status" role={imageCaptureError ? 'alert' : 'status'}>
            {imageCaptureError || (imageCapture ? '正在准备选区…' : '在页面上拖动方框')}
          </span> : editingTextBoxes ? <span className="textbox-mode-status" role="status">点击页面插入，拖动已有文本框</span> :
            drawingTool ? <span className="textbox-mode-status" role="status">在页面拖动绘制{drawingNames[drawingTool]}</span> :
            textBoxControls ? <span className="textbox-mode-status" role="status">拖动把手移动</span> :
            pendingLink ? <button type="button" className="footer-page-note" title={`${pendingLink.name} · 在参考位置右键建立终点`}
              onClick={onManageLinks}><Link2 size={14} />待设链接终点</button> :
            paper && <span className="saved-progress"><span />阅读进度自动保存</span>}
          {pdf && <>
            {pageTranslation.progress ? <button type="button" className="footer-page-note" title="取消翻译" onClick={pageTranslation.cancel}>
              <X size={14} /><span role="status">{pageTranslation.progress.text}</span>
            </button> : <button type="button" className="footer-page-note" aria-pressed={hasTranslation}
              onClick={() => void showPageTranslation()}>
              <Languages size={14} />{hasTranslation ? '收起译文' : pageTranslation.stored.has(page) ? '显示本页译文' : '翻译本页'}
            </button>}
            {hasTranslation && <>
              <button type="button" className="footer-page-note translation-icon" aria-label="适合双栏对照" title="适合双栏对照" onClick={() => {
                const fit = (available - 52 - leftSpace) / (2 * (width / scale))
                reader.zoom(Math.min(scale, fit), undefined, false, true)
                if (viewport.current) viewport.current.scrollLeft = 0
              }}><ArrowLeftRight size={14} /></button>
              <button type="button" className="footer-page-note translation-icon" aria-label="重新翻译本页" title="重新翻译本页"
                disabled={Boolean(pageTranslation.progress)} onClick={() => void showPageTranslation(true)}><RotateCcw size={14} /></button>
            </>}
          </>}
          {pdf && <button type="button" className="footer-page-note" onClick={() => editPageNote(page)} disabled={savingPageNote}>
            <NotebookPen size={14} />本页笔记
          </button>}
        </span>
      </footer>
    </main>
  )
}
