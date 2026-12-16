import { useLayoutEffect, useState, type RefObject } from 'react'
import type { Note, PageRect } from './types'

export type TextBounds = { top: number; bottom: number }
export type Insert = { cut: number; top: number; room: number }
export type PageSlice = { start: number; end: number; top: number }
type CardSize = { width: number; height: number }
type TranslationAnchor = TextBounds & { note: Note; cut: number; left: number; right: number; compact: boolean }
type TranslationBand = TextBounds & { cut: number; anchors: TranslationAnchor[] }
export type TranslationCard = { note: Note; compact: boolean; maxWidth: number; width: number; left: number; top: number;
  arrow?: { fromX: number; fromY: number; toX: number; toY: number } }

const cardGap = 7

export function readerTopInset(scroller: HTMLElement) {
  return Number.parseFloat(getComputedStyle(scroller).paddingBlockStart)
}

export function isMarginNote(note: Note) {
  return (note.kind === 'page-note' || (note.kind === 'comment' && note.rects.length > 0)) && Boolean(note.body.trim())
}

export function useCardSizes(container: RefObject<HTMLElement | null>, cards: { id: string }[]) {
  const [sizes, setSizes] = useState<Record<string, CardSize>>({})
  const keys = JSON.stringify(cards.map((card) => card.id))

  useLayoutEffect(() => {
    const wanted = new Set<string>(JSON.parse(keys))
    const elements = Array.from(container.current?.querySelectorAll<HTMLElement>('[data-page-card]') ?? [])
      .filter((element) => wanted.has(element.dataset.pageCard!))
    function measure() {
      const next = Object.fromEntries(elements.map((element) => [element.dataset.pageCard!, {
        width: element.offsetWidth, height: element.offsetHeight,
      }]))
      setSizes((current) => elements.length === Object.keys(current).length && Object.entries(next).every(([id, size]) =>
        current[id]?.width === size.width && current[id]?.height === size.height) ? current : next)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const element of elements) observer.observe(element)
    return () => observer.disconnect()
  }, [container, keys])
  return sizes
}

function onSameLine(a: TextBounds, b: TextBounds) {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return overlap > Math.min(a.bottom - a.top, b.bottom - b.top) / 2
}

function cutAfter(line: TextBounds, bounds: TextBounds[], height: number) {
  let bottom = line.bottom
  let nextTop = height
  const center = (line.top + line.bottom) / 2
  for (const bound of bounds) {
    if (onSameLine(line, bound)) bottom = Math.max(bottom, bound.bottom)
    else if ((bound.top + bound.bottom) / 2 > center && bound.top > line.top) nextTop = Math.min(nextTop, bound.top)
  }
  // PDF text boxes can overlap by a few pixels even when consecutive lines are distinct.
  return Math.min(height, bottom + 1, nextTop)
}

function lastLine(rects: PageRect[]) {
  const last = rects.reduce((lowest, rect) => rect.y + rect.height / 2 > lowest.y + lowest.height / 2 ? rect : lowest)
  const sameRow = rects.filter((rect) => onSameLine({ top: rect.y, bottom: rect.y + rect.height }, { top: last.y, bottom: last.y + last.height }))
  return sameRow.length ? sameRow : [last]
}

function horizontalPosition(occupied: { left: number; width: number }[], width: number, target: number, inset: number, right: number) {
  let position: number | undefined
  let start = inset
  const ends = [...occupied].sort((a, b) => a.left - b.left).map((card) => ({ ...card, left: card.left - cardGap }))
  ends.push({ left: right, width: 0 })
  for (const item of ends) {
    const end = item.left - width
    if (end >= start) {
      const candidate = Math.max(start, Math.min(end, target))
      if (position === undefined || Math.abs(candidate - target) < Math.abs(position - target)) position = candidate
    }
    start = Math.max(start, item.left + item.width + 2 * cardGap)
  }
  return position
}

export function layoutTranslations(notes: Note[], bounds: TextBounds[], sizes: Record<string, CardSize>, width: number, height: number) {
  const lines = notes.length ? bounds.filter(({ bottom, top }) => bottom > top).sort((a, b) => a.top - b.top) : []
  const bands: TranslationBand[] = []
  const anchors = notes.map((note) => {
    const row = lastLine(note.rects)
    const left = Math.min(...row.map((rect) => rect.x)) * width
    const right = Math.max(...row.map((rect) => rect.x + rect.width)) * width
    const top = Math.min(...row.map((rect) => rect.y)) * height
    const bottom = Math.max(...row.map((rect) => rect.y + rect.height)) * height
    const compact = row.length === note.rects.length && (right - left < width * .55 || note.quote.trim().split(/\s+/).length <= 3)
    return { note, cut: cutAfter({ top, bottom }, lines, height), left, right, top, bottom, compact }
  }).sort((a, b) => a.cut - b.cut || a.top - b.top)
  for (const anchor of anchors) {
    const last = bands.at(-1)
    if (last && (anchor.cut === last.cut || onSameLine(anchor, last))) {
      last.cut = anchor.cut
      last.anchors.push(anchor)
    } else bands.push({ cut: anchor.cut, top: anchor.top, bottom: anchor.bottom, anchors: [anchor] })
  }

  const inserts: Insert[] = []
  const cards: TranslationCard[] = []
  const slices: PageSlice[] = []
  const inset = Math.min(10, width * .04)
  const wideInset = Math.max(inset, Math.min(52, width * .065))
  let added = 0
  let start = 0
  for (const { cut, anchors } of bands) {
    const rows: { height: number; cards: TranslationCard[] }[] = []
    const planned = anchors.map((anchor) => {
      const { note, compact, left, right } = anchor
      const maxWidth = Math.floor(compact ? Math.min(width - 2 * inset, Math.max(105, width * .52)) : width - 2 * wideInset)
      const cardWidth = compact ? Math.min(maxWidth, sizes[note.id]?.width || 46) : maxWidth
      return { ...anchor, maxWidth, cardWidth, fits: compact && cardWidth <= right - left + 1 }
    }).sort((a, b) => Number(b.compact) - Number(a.compact) || Number(b.fits) - Number(a.fits) ||
      a.left - b.left || a.note.createdAt - b.note.createdAt)
    for (const { note, compact, left, right, bottom, maxWidth, cardWidth, fits } of planned) {
      const center = (left + right) / 2
      const ideal = compact ? center - cardWidth / 2 : wideInset
      const row = compact ? rows.find((row) => horizontalPosition(row.cards, cardWidth, ideal, inset, width - inset) !== undefined) : undefined
      const target = row ?? { height: 0, cards: [] }
      if (!row) rows.push(target)
      const x = compact ? horizontalPosition(target.cards, cardWidth, ideal, inset, width - inset) ?? inset : wideInset
      const arrow = compact && (!fits || Math.abs(x - ideal) > 4 || target !== rows[0]) ?
        { fromX: center, fromY: Math.min(cut, bottom + 1) + added, toX: Math.min(x + cardWidth - 6, Math.max(x + 6, center)), toY: 0 } : undefined
      target.cards.push({ note, compact, maxWidth, width: cardWidth, left: x, top: 0, arrow })
      target.height = Math.max(target.height, sizes[note.id]?.height || (compact ? 27 : 62))
    }

    if (cut > start) slices.push({ start, end: cut, top: start + added })
    const top = cut + added
    let rowTop = top + cardGap
    for (const row of rows) {
      for (const card of row.cards) {
        cards.push({ ...card, top: rowTop, arrow: card.arrow && { ...card.arrow, toY: rowTop - 1 } })
      }
      rowTop += row.height + cardGap
    }
    const room = rowTop - top
    inserts.push({ cut, top, room })
    added += room
    start = cut
  }
  if (start < height) slices.push({ start, end: height, top: start + added })
  return { inserts, cards, slices, added }
}

export function displayedY(y: number, inserts: Insert[]) {
  let shift = 0
  for (const insert of inserts) {
    if (insert.cut > y) break
    shift += insert.room
  }
  return y + shift
}

export function originalY(y: number, inserts: Insert[]) {
  let shift = 0
  for (const insert of inserts) {
    if (insert.top + insert.room > y) break
    shift += insert.room
  }
  return y - shift
}

export function sourceY(y: number, inserts: Insert[]) {
  const gap = inserts.find(({ top, room }) => y >= top && y < top + room)
  return gap?.cut ?? originalY(y, inserts)
}
