import type { Excerpt, HighlightColor, Note, NoteAnchor, TextMark } from './types'

const noteLabels: Record<Note['kind'], string> = {
  highlight: '高亮', underline: '下划线', comment: '批注', 'page-note': '本页笔记',
  note: '个人笔记', translation: '页内译文', textbox: '文本框', drawing: '图形',
}

export function noteTitle(note: Note) {
  return note.anchorKind === 'image' ? '图片笔记' : noteLabels[note.kind]
}

export const defaultHighlight: HighlightColor = 'yellow'
export const highlightColors = [
  { id: 'yellow', name: '黄色', ink: '#ffdc61' },
  { id: 'orange', name: '橙色', ink: '#ffac6b' },
  { id: 'pink', name: '粉色', ink: '#f58db7' },
  { id: 'purple', name: '紫色', ink: '#ba9df8' },
  { id: 'blue', name: '蓝色', ink: '#8aaeff' },
  { id: 'cyan', name: '青色', ink: '#64d8ef' },
  { id: 'green', name: '绿色', ink: '#7fda91' },
  { id: 'gray', name: '灰色', ink: '#b6c1cf' },
] as const satisfies ReadonlyArray<{ id: HighlightColor; name: string; ink: string }>

export function highlightInk(color: HighlightColor | undefined) {
  return highlightColors.find((item) => item.id === color)?.ink ?? highlightColors[0].ink
}

export function isTextMark(note: Note): note is TextMark {
  return note.kind === 'highlight' || note.kind === 'underline'
}

export function textNoteAnchor({ paperId, page, text, rects, start, end }: Excerpt): NoteAnchor {
  return { paperId, page, quote: text, rects, start, end }
}

export function sameNoteAnchor(note: NoteAnchor, selection: NoteAnchor) {
  if (note.paperId !== selection.paperId || note.page !== selection.page || note.anchorKind !== selection.anchorKind) return false
  if (note.start !== undefined && note.end !== undefined && selection.start !== undefined && selection.end !== undefined) {
    return note.start === selection.start && note.end === selection.end
  }
  // Older text annotations and image regions use relative page rectangles.
  if ((note.anchorKind !== 'image' && note.quote !== selection.quote) || !note.rects.length || note.rects.length !== selection.rects.length) return false
  return note.rects.every((rect, index) => {
    const other = selection.rects[index]
    return Math.abs(rect.x - other.x) < 0.004 && Math.abs(rect.y - other.y) < 0.004 &&
      Math.abs(rect.width - other.width) < 0.004 && Math.abs(rect.height - other.height) < 0.004
  })
}

export function marksForSelection(notes: Note[], selection: Excerpt | TextMark) {
  const anchor = 'text' in selection ? textNoteAnchor(selection) : selection
  return notes.filter((note): note is TextMark => isTextMark(note) && sameNoteAnchor(note, anchor))
}
