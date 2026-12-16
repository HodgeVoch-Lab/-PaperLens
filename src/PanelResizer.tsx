import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

export type ResizablePanel = 'library' | 'inspector'
type Bounds = { width: number; min: number; max: number }
type Drag = Bounds & { pointerId: number; startX: number; latest: number }

type Props = {
  panel: ResizablePanel
  onResize: (panel: ResizablePanel, width: number) => void
  onDragChange: (active: boolean) => void
}

function measure(handle: HTMLElement, panel: ResizablePanel): Bounds {
  const sidebar = handle.parentElement!
  const workspace = sidebar.closest<HTMLElement>('.app-shell')!
  const other = workspace.querySelector<HTMLElement>(panel === 'library' ? '#inspector-panel' : '#library-panel')
  const styles = getComputedStyle(workspace)
  const minWidth = parseFloat(styles.getPropertyValue(`--${panel}-min`))
  const drawer = getComputedStyle(sidebar).position === 'fixed'
  const maxWidth = drawer
    ? workspace.clientWidth * parseFloat(styles.getPropertyValue(`--${panel}-drawer-limit`)) / 100
    : workspace.clientWidth - (other?.offsetWidth ?? 0) - parseFloat(styles.getPropertyValue('--reader-min'))
  const max = Math.max(0, Math.floor(maxWidth))
  return { width: Math.round(sidebar.getBoundingClientRect().width), min: Math.min(minWidth, max), max }
}

function constrain(width: number, { min, max }: Bounds) {
  return Math.min(max, Math.max(min, Math.round(width)))
}

export default function PanelResizer({ panel, onResize, onDragChange }: Props) {
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [bounds, setBounds] = useState<Bounds>()
  const direction = panel === 'library' ? 1 : -1
  const label = panel === 'library' ? '调整文献区宽度' : '调整翻译区宽度'

  useLayoutEffect(() => {
    const element = handle.current
    const workspace = element?.closest<HTMLElement>('.app-shell')
    if (!element?.parentElement || !workspace) return
    const other = workspace.querySelector(panel === 'library' ? '#inspector-panel' : '#library-panel')
    const updateBounds = () => {
      const next = measure(element, panel)
      setBounds((current) => current?.width === next.width && current.min === next.min && current.max === next.max ? current : next)
    }
    const observer = new ResizeObserver(updateBounds)
    observer.observe(workspace)
    observer.observe(element.parentElement)
    if (other) observer.observe(other)
    updateBounds()
    return () => observer.disconnect()
  }, [panel])

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return
    const element = event.currentTarget
    const current = measure(element, panel)
    if (current.min >= current.max) return
    event.preventDefault()
    element.focus({ preventScroll: true })
    element.setPointerCapture(event.pointerId)
    drag.current = { ...current, pointerId: event.pointerId, startX: event.clientX, latest: current.width }
    onDragChange(true)
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (current?.pointerId !== event.pointerId) return
    const next = constrain(current.width + (event.clientX - current.startX) * direction, current)
    if (next === current.latest) return
    current.latest = next
    onResize(panel, next)
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return
    drag.current = null
    onDragChange(false)
  }

  function adjustWithKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const current = measure(event.currentTarget, panel)
    const step = event.shiftKey ? 48 : 16
    const next = event.key === 'Home' ? current.min : event.key === 'End' ? current.max :
      current.width + (event.key === 'ArrowRight' ? step : -step) * direction
    onResize(panel, constrain(next, current))
  }

  return <div ref={handle} className="panel-resizer" role="separator" tabIndex={0}
    title={`拖动${label}`} aria-label={label} aria-orientation="vertical" aria-controls={`${panel}-panel`}
    aria-valuemin={bounds?.min} aria-valuemax={bounds?.max} aria-valuenow={bounds?.width}
    aria-valuetext={bounds ? `${bounds.width} 像素` : undefined}
    onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
    onLostPointerCapture={finish} onKeyDown={adjustWithKey} />
}
