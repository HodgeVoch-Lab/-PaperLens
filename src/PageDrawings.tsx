import { useId, useRef, useState, type PointerEvent } from 'react'
import { displayedY, sourceY, type Insert } from './page-layout'
import type { DrawingKind, Note, PageDrawing } from './types'

export const drawingNames: Record<DrawingKind, string> = { arrow: '箭头', rectangle: '矩形', ellipse: '椭圆' }

type Props = {
  tool?: DrawingKind
  notes: Note[]
  height: number
  width: number
  inserts: Insert[]
  focusedId?: string
  onSave: (shape: PageDrawing) => Promise<boolean>
}

function clamp(value: number) { return Math.max(0, Math.min(1, value)) }

function endpoints(shape: PageDrawing, width: number, height: number, inserts: Insert[]) {
  return {
    x1: shape.from.x * width, x2: shape.to.x * width,
    y1: displayedY(shape.from.y * height, inserts), y2: displayedY(shape.to.y * height, inserts),
  }
}

export function drawingAt(notes: Note[], x: number, y: number, width: number, height: number, inserts: Insert[]) {
  const tolerance = 8
  return notes.find(({ drawing }) => {
    if (!drawing) return false
    const { x1, x2, y1, y2 } = endpoints(drawing, width, height, inserts)
    if (drawing.kind === 'arrow') {
      const length = Math.hypot(x2 - x1, y2 - y1)
      if (!length) return false
      const along = clamp(((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / (length * length))
      return Math.hypot(x - (x1 + along * (x2 - x1)), y - (y1 + along * (y2 - y1))) <= tolerance
    }
    if (drawing.kind === 'ellipse') {
      const dx = (x - (x1 + x2) / 2) / (Math.abs(x2 - x1) / 2 + tolerance)
      const dy = (y - (y1 + y2) / 2) / (Math.abs(y2 - y1) / 2 + tolerance)
      return Math.hypot(dx, dy) <= 1
    }
    return x >= Math.min(x1, x2) - tolerance && x <= Math.max(x1, x2) + tolerance &&
      y >= Math.min(y1, y2) - tolerance && y <= Math.max(y1, y2) + tolerance
  })
}

export default function PageDrawings({ tool, notes, height, width, inserts, focusedId, onSave }: Props) {
  const marker = useId()
  const gesture = useRef<{ pointer: number; shape: PageDrawing }>(undefined)
  const saving = useRef(false)
  const [draft, setDraft] = useState<PageDrawing>()
  const displayedHeight = height + inserts.reduce((sum, insert) => sum + insert.room, 0)

  function at(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp(sourceY(event.clientY - bounds.top, inserts) / height) }
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!tool || event.button !== 0 || !event.isPrimary || gesture.current || saving.current) return
    const point = at(event)
    const shape = { kind: tool, from: point, to: point }
    gesture.current = { pointer: event.pointerId, shape }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraft(shape)
  }

  async function finish(event: PointerEvent<HTMLDivElement>, cancel: boolean) {
    const active = gesture.current
    if (active?.pointer !== event.pointerId) return
    gesture.current = undefined
    const shape = { ...active.shape, to: cancel ? active.shape.to : at(event) }
    const dx = Math.abs(shape.to.x - shape.from.x) * width
    const dy = Math.abs(shape.to.y - shape.from.y) * height
    if (!cancel && (shape.kind === 'arrow' ? Math.hypot(dx, dy) >= 5 : dx >= 5 && dy >= 5)) {
      saving.current = true
      try { await onSave(shape) } finally { saving.current = false; setDraft(undefined) }
    } else setDraft(undefined)
  }

  function renderShape(shape: PageDrawing) {
    const { x1, x2, y1, y2 } = endpoints(shape, width, height, inserts)
    if (shape.kind === 'arrow') return <line x1={x1} x2={x2} y1={y1} y2={y2} markerEnd={`url(#${marker})`} />
    const w = Math.abs(x2 - x1)
    const h = Math.abs(y2 - y1)
    if (shape.kind === 'ellipse') return <ellipse cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={w / 2} ry={h / 2} />
    return <rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={w} height={h} />
  }

  return <div className="page-drawings" data-active={Boolean(tool)} onPointerDown={start}
    onPointerMove={(event) => {
      const active = gesture.current
      if (active?.pointer === event.pointerId) setDraft({ ...active.shape, to: at(event) })
    }} onPointerUp={(event) => void finish(event, false)} onPointerCancel={(event) => void finish(event, true)}
    onLostPointerCapture={(event) => void finish(event, true)}>
    <svg viewBox={`0 0 ${width} ${displayedHeight}`} aria-hidden="true">
      <defs><marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#2363b7" />
      </marker></defs>
      {[...notes].reverse().map((note) => note.drawing && <g key={note.id} data-note-target={note.id} data-drawing={note.drawing.kind}
        className={focusedId === note.id ? 'drawing-focused' : undefined}>{renderShape(note.drawing)}</g>)}
      {draft && <g className="drawing-preview">{renderShape(draft)}</g>}
    </svg>
  </div>
}
