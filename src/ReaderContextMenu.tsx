import { useLayoutEffect, useRef, useEffect, type KeyboardEvent } from 'react'
import { CircleDot, Eraser, Highlighter, Languages, Link2, Maximize, MessageSquarePlus, Minus, NotebookPen, Plus, Trash2, Underline, type LucideIcon } from 'lucide-react'
import HighlightPalette from './HighlightPalette'
import { defaultHighlight } from './annotations'
import type { DocumentLinkPoint, DocumentLinkSide, Excerpt, HighlightColor, MarkKind, Note, PageMenuRequest, TextMark } from './types'

export type ReaderAction = 'comment' | 'translate'
type Props = {
  request: PageMenuRequest
  onAction: (action: ReaderAction, excerpt: Excerpt) => void
  onMark: (kind: MarkKind, marks: TextMark[], excerpt?: Excerpt, color?: HighlightColor) => void
  highlightColor: HighlightColor
  onZoom: (action: 'in' | 'out' | 'fit') => void
  onPageNote: (page: number) => void
  onRemoveDrawing: (drawing: Note) => void
  pendingLink: boolean
  onSetLinkPoint: (side: DocumentLinkSide, point: DocumentLinkPoint) => void
  onClose: () => void
}

const actions: { id: ReaderAction; label: string; icon: LucideIcon }[] = [
  { id: 'comment', label: '写页边笔记', icon: MessageSquarePlus },
  { id: 'translate', label: '翻译选区', icon: Languages },
]

export default function ReaderContextMenu({ request, onAction, onMark, highlightColor, onZoom, onPageNote, onRemoveDrawing,
  pendingLink, onSetLinkPoint, onClose }: Props) {
  const surface = useRef<HTMLDivElement>(null)
  const returnFocus = useRef(document.activeElement)
  const callbacks = useRef(onClose)
  callbacks.current = onClose

  useLayoutEffect(() => {
    const menu = surface.current
    if (!menu) return
    const x = Math.min(request.x + 2, window.innerWidth - menu.offsetWidth - 8)
    const y = Math.min(request.y + 2, window.innerHeight - menu.offsetHeight - 8)
    menu.style.left = `${Math.max(8, x)}px`
    menu.style.top = `${Math.max(8, y)}px`
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [request])

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !surface.current?.contains(event.target)) callbacks.current()
    }
    const dismissOnResize = () => callbacks.current()
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('resize', dismissOnResize)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('resize', dismissOnResize)
    }
  }, [])

  function navigate(event: KeyboardEvent) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      onClose()
      if (returnFocus.current instanceof HTMLElement) returnFocus.current.focus({ preventScroll: true })
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(surface.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (!buttons.length) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
      (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
    buttons[next].focus({ preventScroll: true })
  }

  const highlights = request.marks?.filter((mark) => mark.kind === 'highlight') ?? []
  const underlines = request.marks?.filter((mark) => mark.kind === 'underline') ?? []
  const hasMarks = highlights.length > 0 || underlines.length > 0
  const activeHighlightColor = highlights.length ? highlights[0].color ?? defaultHighlight : highlightColor

  function changeMark(kind: MarkKind, marks: TextMark[], color?: HighlightColor) {
    onMark(kind, marks, request.excerpt, color)
    onClose()
  }

  function placeLink(side: DocumentLinkSide) {
    if (request.linkPoint) onSetLinkPoint(side, request.linkPoint)
    onClose()
  }

  return <div className="reader-menu" ref={surface} role="menu" aria-label="页面操作" onKeyDown={navigate}
    onContextMenu={(event) => event.preventDefault()}>
    <div className="reader-menu-label">{hasMarks ? '编辑标注' : request.excerpt ? '选区操作' : `第 ${request.page} 页`}</div>
    {request.drawing && <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
      if (request.drawing) onRemoveDrawing(request.drawing)
      onClose()
    }}><Trash2 size={16} />删除图形</button>}
    <button type="button" role="menuitem" tabIndex={-1} disabled={!request.excerpt && !highlights.length}
      onClick={() => changeMark('highlight', highlights)}>
      {highlights.length ? <><Eraser size={16} />取消高亮</> : <><Highlighter size={16} className="menu-icon-highlight" />高亮</>}
    </button>
    {(request.excerpt || highlights.length > 0) && <HighlightPalette menu color={activeHighlightColor}
      select={(color) => changeMark('highlight', highlights, color)} />}
    <button type="button" role="menuitem" tabIndex={-1} disabled={!request.excerpt && !underlines.length}
      onClick={() => changeMark('underline', underlines)}>
      {underlines.length ? <><Eraser size={16} />取消下划线</> : <><Underline size={16} className="menu-icon-underline" />添加下划线</>}
    </button>
    {actions.map(({ id, label, icon: Icon }) =>
      <button type="button" key={id} role="menuitem" tabIndex={-1} disabled={!request.excerpt} onClick={() => {
        if (request.excerpt) onAction(id, request.excerpt)
        onClose()
      }}><Icon size={16} className={`menu-icon-${id}`} />{label}</button>)}
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => { onPageNote(request.page); onClose() }}>
      <NotebookPen size={16} />写本页笔记
    </button>
    <div role="separator" className="reader-menu-rule" />
    <button type="button" role="menuitem" tabIndex={-1} disabled={!request.linkPoint}
      onClick={() => placeLink('start')}><Link2 size={16} />{pendingLink ? '重新建立链接起点' : '建立链接起点'}</button>
    <button type="button" role="menuitem" tabIndex={-1} disabled={!request.linkPoint || !pendingLink}
      onClick={() => placeLink('end')}><CircleDot size={16} />建立链接终点</button>
    <div role="separator" className="reader-menu-rule" />
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => { onZoom('in'); onClose() }}><Plus size={16} />放大</button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => { onZoom('out'); onClose() }}><Minus size={16} />缩小</button>
    <button type="button" role="menuitem" tabIndex={-1} onClick={() => { onZoom('fit'); onClose() }}><Maximize size={16} />适合宽度</button>
  </div>
}
