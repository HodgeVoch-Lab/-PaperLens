import { useRef, useState, type PointerEvent } from 'react'
import { Grip, Pencil } from 'lucide-react'
import { displayedY, sourceY, type Insert } from './page-layout'
import RichNoteBody from './RichNoteBody'
import type { PageRect, TextBoxNote } from './types'

type Point = Pick<PageRect, 'x' | 'y'>
type Props = {
  active: boolean
  height: number
  width: number
  inserts: Insert[]
  notes: TextBoxNote[]
  controlsId?: string
  focusedId?: string
  onPlace: (rect: PageRect, existing?: TextBoxNote) => void
  onMove: (note: TextBoxNote, rect: PageRect) => Promise<boolean>
}

function withinPage(rect: PageRect, point: Point): PageRect {
  return { ...rect, x: Math.max(0, Math.min(1 - rect.width, point.x)), y: Math.max(0, Math.min(1 - rect.height, point.y)) }
}

export default function PageTextBoxes({ active, height, width, inserts, notes, controlsId, focusedId, onPlace, onMove }: Props) {
  const layer = useRef<HTMLDivElement>(null)
  const drag = useRef<{ note: TextBoxNote; pointer: number; rect: PageRect; offset: Point; startedAt: Point }>(undefined)
  const saving = useRef(false)
  const [position, setPosition] = useState<{ id: string; rect: PageRect }>()

  function pagePoint(x: number, y: number): Point {
    const bounds = layer.current!.getBoundingClientRect()
    return { x: (x - bounds.left) / bounds.width, y: sourceY(y - bounds.top, inserts) / height }
  }

  function beginMove(event: PointerEvent<HTMLElement>, note: TextBoxNote) {
    if (!event.isPrimary || event.button !== 0 || drag.current || saving.current) return
    const point = pagePoint(event.clientX, event.clientY)
    const rect = note.rects[0]
    const textHeight = event.currentTarget.closest('.page-textbox')?.querySelector('.page-textbox-content')?.getBoundingClientRect().height
    drag.current = { note, pointer: event.pointerId, rect: { ...rect, height: textHeight ? textHeight / height : rect.height },
      offset: { x: point.x - rect.x, y: point.y - rect.y }, startedAt: { x: event.clientX, y: event.clientY } }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function movedRect(event: PointerEvent<HTMLElement>, offset: Point, rect: PageRect) {
    const point = pagePoint(event.clientX, event.clientY)
    return { ...rect, x: point.x - offset.x, y: point.y - offset.y }
  }

  async function finishMove(event: PointerEvent<HTMLElement>, cancelled: boolean) {
    const gesture = drag.current
    if (gesture?.pointer !== event.pointerId) return
    drag.current = undefined
    const moved = Math.hypot(event.clientX - gesture.startedAt.x, event.clientY - gesture.startedAt.y) >= 3
    if (!cancelled && moved) {
      const rect = movedRect(event, gesture.offset, gesture.rect)
      setPosition({ id: gesture.note.id, rect })
      saving.current = true
      try {
        await onMove(gesture.note, rect)
      } finally {
        saving.current = false
        setPosition(undefined)
      }
      return
    }
    setPosition(undefined)
  }

  function moveHandlers(note: TextBoxNote) {
    return {
      onPointerDown: (event: PointerEvent<HTMLElement>) => beginMove(event, note),
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const gesture = drag.current
        if (gesture?.pointer === event.pointerId) {
          setPosition({ id: gesture.note.id, rect: movedRect(event, gesture.offset, gesture.rect) })
        }
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => void finishMove(event, false),
      onPointerCancel: (event: PointerEvent<HTMLElement>) => void finishMove(event, true),
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => void finishMove(event, true),
    }
  }

  return <div className="page-textbox-layer" ref={layer} data-active={active} onClick={active ? (event) => {
    if (event.target !== event.currentTarget || event.button !== 0) return
    const point = pagePoint(event.clientX, event.clientY)
    onPlace(withinPage({ x: 0, y: 0, width: .32, height: .045 }, point))
  } : undefined}>
    {notes.map((note) => {
      const rect = position?.id === note.id ? position.rect : note.rects[0]
      const roomOnRight = 1 - rect.x - rect.width
      return <div key={note.id} className={`page-textbox${focusedId === note.id ? ' page-textbox-focused' : ''}`}
        data-near-edge={rect.x < 0 || rect.x + rect.width > 1 || rect.y < 0 || rect.y + rect.height > 1 ? true : undefined}
        data-note-target={note.id} style={{ left: `${rect.x * 100}%`, width: `${rect.width * 100}%`,
          top: displayedY(rect.y * height, inserts), fontSize: Math.min(32, Math.max(10, width / 47)) }}>
        <div className="page-textbox-content" {...(active ? moveHandlers(note) : {})}
          onDoubleClick={active ? () => onPlace(rect, note) : undefined}>
          <RichNoteBody body={note.body} richText={note.richText} />
        </div>
        {(active || controlsId === note.id) && <div className="textbox-actions"
          data-left={roomOnRight * width < 30 && rect.x > roomOnRight} data-up={height * (1 - rect.y) < 56}>
          <button type="button" className="textbox-move-button" aria-label="拖动文本框" title="按住拖动文本框" {...moveHandlers(note)}>
            <Grip size={16} />
          </button>
          <button type="button" className="textbox-edit-button" aria-label="编辑文本框" title="编辑文本框"
            onClick={() => onPlace(rect, note)}><Pencil size={14} /></button>
        </div>}
      </div>
    })}
  </div>
}
