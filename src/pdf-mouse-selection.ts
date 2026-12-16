import { readerTopInset } from './page-layout'

type TextRun = { node: Text; left: number; right: number; top: number; bottom: number }
type Caret = { node: Text; offset: number }
type Drag = {
  anchor: Caret
  x: number
  y: number
  startX: number
  startY: number
  moved: boolean
  runs: Map<HTMLElement, TextRun[]>
}

function measureRuns(layer: HTMLElement): TextRun[] {
  if (layer.dataset.mainRotation && layer.dataset.mainRotation !== '0') return []
  const box = layer.getBoundingClientRect()
  return Array.from(layer.querySelectorAll<HTMLElement>('span[role="presentation"]')).flatMap((span) => {
    const node = span.firstChild
    if (!node || node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim() ||
      span.dir === 'rtl' || span.style.getPropertyValue('--rotate')) return []
    const rect = span.getBoundingClientRect()
    return rect.width && rect.height ? [{ node: node as Text, left: rect.left - box.left, right: rect.right - box.left,
      top: rect.top - box.top, bottom: rect.bottom - box.top }] : []
  })
}

function distance(point: number, start: number, end: number) {
  return Math.max(start - point, point - end, 0)
}

function caretOffset(run: TextRun, x: number, box: DOMRect) {
  if (x <= run.left) return 0
  if (x >= run.right) return run.node.length
  const absoluteX = x + box.left
  const lineY = box.top + (run.top + run.bottom) / 2
  const caret = document.caretPositionFromPoint?.(absoluteX, lineY)
  if (caret?.offsetNode === run.node) return caret.offset
  const nativeRange = document.caretRangeFromPoint?.(absoluteX, lineY)
  if (nativeRange?.startContainer === run.node) return nativeRange.startOffset

  // When the hit is over an overlay or interline gap, use the run's measured character boundaries.
  const graphemes = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(run.node.data), (part) => part.index)
    : Array.from(run.node.data.matchAll(/./gsu), (part) => part.index)
  graphemes.push(run.node.length)
  const range = document.createRange()
  const at = (index: number) => {
    range.setStart(run.node, graphemes[index])
    range.collapse(true)
    return range.getBoundingClientRect().left
  }
  let first = 0
  let last = graphemes.length - 1
  while (last - first > 1) {
    const middle = Math.floor((first + last) / 2)
    if (at(middle) < absoluteX) first = middle
    else last = middle
  }
  return Math.abs(absoluteX - at(first)) <= Math.abs(at(last) - absoluteX) ? graphemes[first] : graphemes[last]
}

function hitText(layer: HTMLElement, runs: TextRun[], clientX: number, clientY: number, starting = false): Caret | undefined {
  const box = layer.getBoundingClientRect()
  const x = clientX - box.left
  const y = clientY - box.top
  let bestRun: TextRun | undefined
  let bestVertical = Infinity
  let bestHorizontal = Infinity
  for (const run of runs) {
    const vertical = distance(y, run.top, run.bottom)
    const horizontal = distance(x, run.left, run.right)
    if (starting && (vertical > 8 || horizontal > 24)) continue
    if (!bestRun || vertical < bestVertical || (vertical === bestVertical && horizontal < bestHorizontal)) {
      bestRun = run
      bestVertical = vertical
      bestHorizontal = horizontal
    }
  }
  return bestRun && { node: bestRun.node, offset: caretOffset(bestRun, x, box) }
}

export function bindPdfMouseSelection(layer: HTMLElement, onFinish: () => void) {
  let drag: Drag | undefined
  let mouse = false
  let frame = 0
  const scroller = layer.closest<HTMLElement>('.reader-scroll')

  function update(active: Drag) {
    if (!active.anchor.node.isConnected) return
    const target = document.elementFromPoint(active.x, active.y)?.closest<HTMLElement>('.textLayer') ?? layer
    let runs = active.runs.get(target)
    if (!runs) {
      runs = measureRuns(target)
      active.runs.set(target, runs)
    }
    const end = hitText(target, runs, active.x, active.y)
    if (end) window.getSelection()?.setBaseAndExtent(active.anchor.node, active.anchor.offset, end.node, end.offset)
  }

  function scrollDrag() {
    frame = 0
    if (!drag?.moved || !scroller) return
    const bounds = scroller.getBoundingClientRect()
    const top = bounds.top + readerTopInset(scroller)
    const dy = drag.y < top + 18 ? -Math.min(24, (top + 18 - drag.y) / 2) :
      drag.y > bounds.bottom - 18 ? Math.min(24, (drag.y - bounds.bottom + 18) / 2) : 0
    const dx = drag.x < bounds.left + 18 ? -Math.min(24, (bounds.left + 18 - drag.x) / 2) :
      drag.x > bounds.right - 18 ? Math.min(24, (drag.x - bounds.right + 18) / 2) : 0
    const { scrollTop, scrollLeft } = scroller
    scroller.scrollBy(dx, dy)
    if (scrollTop === scroller.scrollTop && scrollLeft === scroller.scrollLeft) return
    update(drag)
    frame = window.requestAnimationFrame(scrollDrag)
  }

  function detectMouse(event: PointerEvent) {
    mouse = event.pointerType === 'mouse'
  }

  function begin(event: MouseEvent) {
    if (!mouse || event.button !== 0 || event.detail !== 1 || event.shiftKey || event.ctrlKey ||
      event.metaKey || event.altKey || event.defaultPrevented) return
    if (event.target instanceof HTMLElement &&
      (event.target.closest('[dir="rtl"]') || event.target.style.getPropertyValue('--rotate'))) return
    const runs = measureRuns(layer)
    const anchor = hitText(layer, runs, event.clientX, event.clientY, true)
    if (!anchor) return
    event.preventDefault()
    window.getSelection()?.collapse(anchor.node, anchor.offset)
    drag = { anchor, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
      moved: false, runs: new Map([[layer, runs]]) }
  }

  function stop() {
    drag = undefined
    if (frame) window.cancelAnimationFrame(frame)
    frame = 0
  }

  function move(event: MouseEvent) {
    if (!drag) return
    if ((event.buttons & 1) === 0) {
      stop()
      return
    }
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 2) return
    drag.moved = true
    drag.x = event.clientX
    drag.y = event.clientY
    update(drag)
    if (!frame) frame = window.requestAnimationFrame(scrollDrag)
  }

  function finish(event: MouseEvent) {
    if (!drag || event.button !== 0) return
    if (drag.moved) {
      drag.x = event.clientX
      drag.y = event.clientY
      update(drag)
    }
    stop()
    onFinish()
  }

  layer.addEventListener('pointerdown', detectMouse)
  layer.addEventListener('mousedown', begin)
  document.addEventListener('mousemove', move)
  document.addEventListener('mouseup', finish)
  window.addEventListener('blur', stop)
  return {
    get dragging() { return Boolean(drag) },
    destroy() {
      stop()
      layer.removeEventListener('pointerdown', detectMouse)
      layer.removeEventListener('mousedown', begin)
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', finish)
      window.removeEventListener('blur', stop)
    },
  }
}
