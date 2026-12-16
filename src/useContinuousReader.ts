import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { isMarginNote, readerTopInset } from './page-layout'
import type { Note, PageJump, Paper } from './types'

const pageInset = 18
const legacyPagePadding = 61
type Intent = 'page' | 'restore' | 'zoom' | 'note' | 'search'
type Anchor = { page: number; offset: number; y: number; horizontal?: { ratio: number; x: number } }
type Navigation = Anchor & { intent: Intent; legacyScroll?: number; resetHorizontal?: boolean }

type Options = {
  viewport: RefObject<HTMLDivElement | null>
  stack: RefObject<HTMLDivElement | null>
  paper: Paper | undefined
  pageCount: number
  loaded: boolean
  jump: PageJump | undefined
  focusedNote: Note | undefined
  onChange: (changes: Partial<Paper>) => void
}

function clampRatio(value: number) {
  return Math.max(0, Math.min(1, value))
}

export function useContinuousReader({ viewport, stack, paper, pageCount, loaded, jump, focusedNote, onChange }: Options) {
  const [page, setPage] = useState(paper?.page ?? 1)
  const [scale, setScale] = useState(paper?.scale ?? 1)
  const [range, setRange] = useState(() => ({ first: Math.max(1, (paper?.page ?? 1) - 1), last: (paper?.page ?? 1) + 1 }))
  const latest = useRef({ paper, onChange })
  latest.current = { paper, onChange }
  const currentScale = useRef(scale)
  const pending = useRef<Navigation | undefined>(undefined)
  const initialized = useRef(false)
  const frame = useRef(0)
  const scrollTimer = useRef(0)
  const zoomTimer = useRef(0)
  const readyFrame = useRef(0)

  function getSlot(number: number) {
    return stack.current?.children.item(number - 1) as HTMLElement | null | undefined
  }

  function pageAt(position: number) {
    let first = 1
    let last = stack.current?.children.length ?? 0
    while (first < last) {
      const middle = Math.ceil((first + last) / 2)
      if ((getSlot(middle)?.offsetTop ?? Infinity) <= position) first = middle
      else last = middle - 1
    }
    return first
  }

  function capture(y = pageInset, x?: number): Anchor | undefined {
    const scroller = viewport.current
    if (!scroller || !stack.current) return
    const position = scroller.scrollTop + y + .5
    const number = pageAt(position)
    const slot = getSlot(number)
    if (!slot) return
    const sheet = slot.querySelector('.pdf-sheet')?.getBoundingClientRect()
    const horizontal = sheet && x !== undefined ? {
      x,
      ratio: clampRatio((scroller.getBoundingClientRect().left + x - sheet.left) / sheet.width),
    } : undefined
    return { page: number, offset: clampRatio((position - .5 - slot.offsetTop) / Math.max(1, slot.offsetHeight)),
      y, horizontal }
  }

  function place(anchor: Navigation) {
    const scroller = viewport.current
    const slot = getSlot(anchor.page)
    if (!scroller || !slot) return
    const offset = anchor.legacyScroll === undefined ? anchor.offset * slot.offsetHeight :
      anchor.legacyScroll * Math.max(0, slot.offsetHeight - (scroller.clientHeight - readerTopInset(scroller)) + legacyPagePadding)
    scroller.scrollTop = slot.offsetTop + offset - anchor.y
    if (anchor.resetHorizontal) scroller.scrollLeft = 0
    else if (anchor.horizontal) {
      const sheet = slot.querySelector('.pdf-sheet')?.getBoundingClientRect()
      if (sheet) scroller.scrollLeft += sheet.left + sheet.width * anchor.horizontal.ratio -
        scroller.getBoundingClientRect().left - anchor.horizontal.x
    }
  }

  function publish() {
    const entry = latest.current.paper
    const position = capture()
    if (!entry || !position || pending.current) return
    if (entry.page !== position.page || entry.pageOffset === undefined || Math.abs(entry.pageOffset - position.offset) > .0005) {
      latest.current.onChange({ page: position.page, pageOffset: position.offset })
    }
  }

  function syncViewport(save = false) {
    const scroller = viewport.current
    if (!scroller || !stack.current) return
    const top = scroller.scrollTop
    const height = scroller.clientHeight - readerTopInset(scroller)
    const first = pageAt(top - height * .7)
    const last = pageAt(top + height * 1.7)
    setRange((previous) => previous.first === first && previous.last === last ? previous : { first, last })
    const request = pending.current
    setPage(request?.page ?? pageAt(top + pageInset + .5))
    if (save && !request) {
      window.clearTimeout(scrollTimer.current)
      scrollTimer.current = window.setTimeout(publish, 130)
    }
  }

  function finishPosition() {
    pending.current = undefined
    syncViewport()
    publish()
  }

  function cancelAnchor(intent: 'note' | 'search') {
    if (pending.current?.intent === intent) finishPosition()
  }

  function interruptNavigation() {
    pending.current = undefined
  }

  function begin(request: Navigation) {
    const scroller = viewport.current
    const slot = getSlot(request.page)
    if (!scroller || !slot) return
    window.clearTimeout(scrollTimer.current)
    pending.current = request
    const anchored = request.intent === 'note' || request.intent === 'search'
    const samePage = capture()?.page === request.page
    if (!anchored || !samePage) place(request)
    syncViewport()
    if (!anchored && slot.querySelector('[data-rendered="true"]')) finishPosition()
  }

  function navigate(number: number, intent: 'page' | 'note' | 'search' = 'page') {
    if (!loaded || !Number.isFinite(number) || !pageCount) return
    const next = Math.max(1, Math.min(pageCount, Math.trunc(number)))
    if (intent === 'page') latest.current.onChange({ page: next, pageOffset: 0 })
    begin({ page: next, offset: 0, y: pageInset, intent })
  }

  function onPageReady(number: number) {
    if (pending.current?.page !== number) {
      syncViewport()
      return
    }
    window.cancelAnimationFrame(readyFrame.current)
    readyFrame.current = window.requestAnimationFrame(() => {
      const request = pending.current
      if (request?.page !== number) return
      if (request.intent === 'note' || request.intent === 'search') {
        if (getSlot(number)?.querySelector('.pdf-status.error')) finishPosition()
        return
      }
      place(request)
      finishPosition()
    })
  }

  function locate(number: number, element: HTMLElement, annotation = false) {
    const request = pending.current
    const scroller = viewport.current
    const slot = getSlot(number)
    if (!scroller || !slot || request?.page !== number || !['note', 'search'].includes(request.intent)) return
    const box = element.getBoundingClientRect()
    const visible = scroller.getBoundingClientRect()
    const top = visible.top + readerTopInset(scroller)
    const right = visible.left + scroller.clientWidth - 10
    if (box.left < visible.left + 10) scroller.scrollLeft += box.left - visible.left - 10
    else if (box.right > right) scroller.scrollLeft += Math.min(box.right - right, box.left - visible.left - 10)
    if (!annotation || box.top < top + 12 || box.bottom > visible.top + scroller.clientHeight - 12) {
      scroller.scrollTop = Math.max(slot.offsetTop - pageInset, scroller.scrollTop + box.top - top - 56)
    }
    finishPosition()
  }

  function onScroll() {
    if (frame.current) return
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0
      syncViewport(true)
    })
  }

  function zoom(next: number, origin?: { x: number; y: number }, wheel = false, fit = false) {
    const scroller = viewport.current
    if (!loaded || !scroller) return
    const bounded = Math.round(Math.max(.5, Math.min(2.5, next)) * 100) / 100
    if (bounded === currentScale.current) {
      if (fit) scroller.scrollLeft = 0
      return
    }
    const anchor = capture(origin ? origin.y - readerTopInset(scroller) : pageInset, fit ? undefined : origin?.x)
    if (anchor) pending.current = { ...anchor, intent: 'zoom', resetHorizontal: fit }
    currentScale.current = bounded
    setScale(bounded)
    window.clearTimeout(zoomTimer.current)
    const commit = () => latest.current.onChange({ scale: bounded })
    if (wheel) zoomTimer.current = window.setTimeout(commit, 125)
    else commit()
  }

  useLayoutEffect(() => {
    if (!loaded || initialized.current) return
    const saved = latest.current.paper
    if (!saved) return
    initialized.current = true
    begin({ page: Math.min(pageCount, Math.max(1, saved.page)), offset: clampRatio(saved.pageOffset ?? 0),
      y: pageInset, intent: 'restore', legacyScroll: saved.pageOffset === undefined ? saved.scroll : undefined,
      resetHorizontal: true })
  }, [loaded, pageCount])

  useLayoutEffect(() => {
    if (loaded && jump && !focusedNote) navigate(jump.page, jump.text || jump.link ? 'search' : 'page')
  }, [loaded, jump])

  useLayoutEffect(() => {
    if (loaded && focusedNote?.paperId === paper?.id && focusedNote) {
      navigate(focusedNote.page, focusedNote.rects.length || isMarginNote(focusedNote) ? 'note' : 'page')
    } else cancelAnchor('note')
  }, [loaded, focusedNote])

  useLayoutEffect(() => {
    const request = pending.current
    if (!request || request.intent !== 'zoom') return
    place(request)
    syncViewport()
    if (getSlot(request.page)?.querySelector('[data-rendered="true"]')) finishPosition()
  }, [scale])

  useEffect(() => {
    const scroller = viewport.current
    if (!loaded || !scroller || !stack.current) return
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) {
        interruptNavigation()
        return
      }
      event.preventDefault()
      if (!event.deltaY) return
      const bounds = scroller!.getBoundingClientRect()
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 :
        event.deltaMode === 2 ? scroller!.clientHeight - readerTopInset(scroller!) : 1)
      zoom(currentScale.current * Math.exp(-pixels * .0018), { x: event.clientX - bounds.left, y: event.clientY - bounds.top }, true)
    }
    const observer = new ResizeObserver(() => syncViewport())
    observer.observe(scroller)
    observer.observe(stack.current)
    scroller.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      scroller.removeEventListener('wheel', wheel)
      window.cancelAnimationFrame(frame.current)
      window.cancelAnimationFrame(readyFrame.current)
      window.clearTimeout(scrollTimer.current)
      window.clearTimeout(zoomTimer.current)
    }
  }, [loaded])

  return { page, scale, range, navigate, cancelAnchor, interruptNavigation, onPageReady, locate, onScroll, zoom }
}
