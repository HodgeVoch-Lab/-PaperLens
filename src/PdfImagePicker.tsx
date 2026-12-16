import { useRef, useState, type PointerEvent } from 'react'
import { displayedY, sourceY, type Insert } from './page-layout'
import type { PageRect } from './types'

type Point = { x: number; y: number }
type Props = {
  active: boolean
  pending: boolean
  height: number
  inserts: Insert[]
  selected?: PageRect
  onSelect: (rect: PageRect) => void
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}

function pointAt(event: PointerEvent<HTMLDivElement>, box: DOMRect): Point {
  return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) }
}

function between(start: Point, end: Point): PageRect {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) }
}

export default function PdfImagePicker({ active, pending, height, inserts, selected, onSelect }: Props) {
  const drag = useRef<{ pointer: number; start: Point }>(undefined)
  const [drawing, setDrawing] = useState<PageRect>()

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    event.preventDefault()
    const element = event.currentTarget
    element.setPointerCapture(event.pointerId)
    const start = pointAt(event, element.getBoundingClientRect())
    drag.current = { pointer: event.pointerId, start }
    setDrawing(between(start, start))
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const gesture = drag.current
    if (gesture?.pointer !== event.pointerId) return
    drag.current = undefined
    setDrawing(undefined)
    if (cancelled) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const box = between(gesture.start, pointAt(event, bounds))
    if (box.width * bounds.width < 8) return
    const top = clamp(sourceY(box.y * bounds.height, inserts) / height)
    const bottom = clamp(sourceY((box.y + box.height) * bounds.height, inserts) / height)
    if ((bottom - top) * height < 8) return
    onSelect({ x: box.x, y: top, width: box.width, height: bottom - top })
  }

  const visibleHeight = height + inserts.reduce((sum, insert) => sum + insert.room, 0)
  const top = selected ? displayedY(selected.y * height, inserts) : 0
  const bottom = selected ? displayedY((selected.y + selected.height) * height, inserts) : 0
  const frame = drawing ?? (selected && { ...selected, y: top / visibleHeight, height: (bottom - top) / visibleHeight })
  return <div className={`image-picker${active ? ' image-picker-active' : ''}`} aria-hidden="true"
    onPointerDown={active ? begin : undefined}
    onPointerMove={(event) => {
      const gesture = drag.current
      if (gesture?.pointer === event.pointerId) setDrawing(between(gesture.start, pointAt(event, event.currentTarget.getBoundingClientRect())))
    }}
    onPointerUp={(event) => finish(event, false)}
    onPointerCancel={(event) => finish(event, true)} onLostPointerCapture={(event) => finish(event, true)}>
    {frame && <span className={`image-pick-frame${pending && !drawing ? ' image-pick-pending' : ''}`}
      style={{ left: `${frame.x * 100}%`, top: `${frame.y * 100}%`, width: `${frame.width * 100}%`, height: `${frame.height * 100}%` }} />}
  </div>
}
