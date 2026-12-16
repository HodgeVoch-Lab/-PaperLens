import { lazy, Suspense, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Maximize2, MessageSquare, Minimize2, Minus, NotebookPen, Pencil, Trash2 } from 'lucide-react'
import { useCardSizes } from './page-layout'
import RichNoteBody from './RichNoteBody'
import type { Note, NoteDraft } from './types'

export const noteMarkerWidth = 36
const noteGap = 8
const RichNoteEditor = lazy(() => import('./RichNoteEditor'))

export type PageNoteEditor = {
  focusRequest: object
  expanded: boolean
  reveal: boolean
  draft: NoteDraft
  saving: boolean
  onToggleSize: () => void
  onChange: (draft: NoteDraft) => void
  onSave: () => void
  onCancel: () => void
  onCollapse: () => void
}

type Props = {
  notes: Note[]
  page: number
  pageHeight: number
  editor?: PageNoteEditor
  anchorY: (note: Note) => number
  onToggle: (note: Note) => void
  onTogglePreview: (note: Note) => void
  onEditPage: (expanded: boolean) => void
  onSaveComment: (note: Note, draft: NoteDraft) => Promise<boolean>
  onRemoveNote: (note: Note) => Promise<boolean>
}

function NoteSizeButton({ expanded, editing = false, onToggle }: { expanded: boolean; editing?: boolean; onToggle: () => void }) {
  return <button type="button" className="margin-note-preview-toggle" aria-expanded={expanded} onClick={onToggle}>
    {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
    {editing ? (expanded ? '缩小笔记' : '放大笔记') : (expanded ? '缩略显示' : '展开全文')}
  </button>
}

function MarginNoteContent({ note }: { note: Note }) {
  const body = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const expanded = Boolean(note.previewExpanded)

  useLayoutEffect(() => {
    const box = body.current
    if (expanded || !box) return
    const measure = () => setOverflow(box.scrollHeight > box.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    if (box.firstElementChild) observer.observe(box.firstElementChild)
    return () => observer.disconnect()
  }, [expanded, note.body, note.richText])

  return <div className="margin-note-preview" data-expanded={expanded}>
      {note.quote && !note.savedAnswerIds?.length && <blockquote className="margin-note-preview-quote" lang={note.anchorKind === 'image' ? undefined : 'en'}>{note.quote}</blockquote>}
      <div ref={body} className="margin-note-preview-body" data-overflow={overflow}>
        <div className="margin-note-preview-content"><RichNoteBody body={note.body} richText={note.richText} /></div>
      </div>
  </div>
}

function MarginCommentCard({ note, contentId, offset, onTogglePreview, onSave, onRemove }: {
  note: Note
  contentId: string
  offset: number
  onTogglePreview: (note: Note) => void
  onSave: Props['onSaveComment']
  onRemove: Props['onRemoveNote']
}) {
  const [draft, setDraft] = useState<{ base: Note; content: NoteDraft }>()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const editing = Boolean(draft)
  const name = note.anchorKind === 'image' ? '图片笔记' : '划线笔记'

  useLayoutEffect(() => {
    if (editing && !confirmDelete) input.current?.focus({ preventScroll: true })
  }, [editing, confirmDelete])

  async function save() {
    const body = draft?.content.body.trim()
    if (!draft || !body || busy) return
    setBusy(true)
    try {
      if (await onSave(draft.base, { ...draft.content, body })) setDraft(undefined)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (busy) return
    setBusy(true)
    try {
      await onRemove(note)
    } finally {
      setBusy(false)
    }
  }

  return <article id={contentId} className={`page-note-card${note.previewExpanded ? ' page-note-card-large' : ''}`} style={{ marginTop: offset }}
    data-page-card={note.id} data-note-target={note.id} aria-label="笔记内容">
    <header className="page-note-heading">
      <h3><MessageSquare size={14} />{note.anchorKind === 'image' ? '图片笔记' : '页边笔记'}</h3>
      {!editing && !confirmDelete && <NoteSizeButton expanded={Boolean(note.previewExpanded)} onToggle={() => onTogglePreview(note)} />}
      {!confirmDelete && <div className="margin-note-actions">
        {!editing && <button type="button" className="icon-button" aria-label={`编辑${name}`} title={`编辑${name}`}
          onClick={() => setDraft({ base: note, content: { body: note.body, richText: note.richText } })}><Pencil /></button>}
        <button type="button" className="icon-button" aria-label={`删除${name}`} title={`删除${name}`} disabled={busy}
          onClick={() => setConfirmDelete(true)}><Trash2 /></button>
      </div>}
    </header>
    {confirmDelete ? <div className="confirm-delete" role="group" aria-label={`确认删除${name}`}>
      <p>删除这条{name}？</p>
      <div className="entry-actions">
        <button type="button" className="light-button" onClick={() => setConfirmDelete(false)} disabled={busy}>取消</button>
        <button type="button" className="danger-button" onClick={() => void remove()} disabled={busy}>确认删除</button>
      </div>
    </div> : draft?.base.richText ? <Suspense fallback={<p role="status">正在打开编辑器…</p>}>
      <RichNoteEditor label={`${name}内容`} draft={draft.content} saving={busy} focusRequest={draft.base} saveLabel={`保存${name}`}
        onChange={(content) => setDraft((current) => current && { ...current, content })}
        onSave={() => void save()} onCancel={() => setDraft(undefined)} />
    </Suspense> : draft ? <form className="margin-note-edit" onSubmit={(event) => { event.preventDefault(); void save() }}>
      {note.quote && <blockquote className="margin-note-edit-quote" lang={note.anchorKind === 'image' ? undefined : 'en'}>{note.quote}</blockquote>}
      <textarea ref={input} aria-label={`${name}内容`} value={draft.content.body} disabled={busy}
        onChange={(event) => setDraft({ ...draft, content: { body: event.target.value } })} />
      <div className="entry-actions">
        <button type="button" className="light-button" onClick={() => setDraft(undefined)} disabled={busy}>取消</button>
        <button type="submit" className="dark-button" disabled={busy || !draft.content.body.trim()}>保存{name}</button>
      </div>
    </form> : <MarginNoteContent note={note} />}
  </article>
}

export default function PageMarginNotes({ notes, page, pageHeight, editor, anchorY, onToggle, onTogglePreview, onEditPage,
  onSaveComment, onRemoveNote }: Props) {
  const margin = useRef<HTMLElement>(null)
  const anchoredNotes = notes.filter((note) => note.kind === 'comment')
  const expanded = anchoredNotes.filter((note) => !note.collapsed)
  const pageNote = notes.find((note) => note.kind === 'page-note')
  const pageOpen = Boolean(editor || (pageNote && !pageNote.collapsed))
  const pageExpanded = pageOpen && (editor?.expanded ?? Boolean(pageNote?.previewExpanded))
  const pageCardId = `page-note-card-${page}`
  const sizes = useCardSizes(margin, pageOpen ? [...expanded, { id: pageCardId }] : expanded)
  const pageCardHeight = pageExpanded ? pageHeight / 2 : pageOpen ? sizes[pageCardId]?.height ?? (editor ? 352 : 62) : 0
  let nextMarker = noteMarkerWidth + noteGap
  let nextCard = Math.max(noteMarkerWidth, pageCardHeight) + noteGap
  const rows = anchoredNotes.map((note) => ({ note, anchor: anchorY(note) }))
    .sort((a, b) => a.anchor - b.anchor || a.note.createdAt - b.note.createdAt)
    .map(({ note, anchor }) => {
      const top = Math.max(nextMarker, anchor - 8)
      nextMarker = top + noteMarkerWidth + noteGap
      const cardTop = Math.max(nextCard, top)
      const height = !note.collapsed && note.previewExpanded ? pageHeight : sizes[note.id]?.height ?? 0
      if (!note.collapsed) nextCard = cardTop + Math.max(noteMarkerWidth, height) + noteGap
      return { note, top, offset: cardTop - top }
    })
  const pageAction = pageOpen ? '隐藏本页笔记' : pageNote ? '显示本页笔记' : '写本页笔记'
  return <aside ref={margin} className="page-notes"
    aria-label="页边笔记" style={{ minHeight: Math.max(nextMarker, nextCard), '--page-note-height': `${pageHeight}px` } as CSSProperties}>
    <div className="page-note-row page-note-whole">
      <button type="button" className="page-note-toggle page-note-write" aria-label={`${pageAction}（第 ${page} 页）`}
        title={pageAction} aria-controls={pageOpen ? pageCardId : undefined} aria-expanded={pageOpen}
        data-note-target={pageNote?.id} disabled={editor?.saving}
        onClick={() => {
          if (!pageOpen) { onEditPage(true); return }
          editor?.onCollapse()
          if (pageNote && !pageNote.collapsed) onToggle(pageNote)
        }}>
        {pageOpen ? <Minus size={16} /> : <NotebookPen size={17} />}
      </button>
      {pageOpen && <article id={pageCardId} className={`page-note-card whole-page-note${pageExpanded ? ' page-note-card-large' : ''}`}
        aria-label={`第 ${page} 页笔记`} data-page-card={pageCardId} data-note-target={pageNote?.id}>
        <header className="page-note-heading">
          <h3><NotebookPen size={14} />第 {page} 页笔记</h3>
          {editor ? <NoteSizeButton expanded={pageExpanded} editing onToggle={editor.onToggleSize} /> : pageNote && <>
            <NoteSizeButton expanded={pageExpanded} onToggle={() => pageExpanded ? onTogglePreview(pageNote) : onEditPage(true)} />
            <button type="button" className="icon-button" aria-label={`编辑第 ${page} 页笔记`} title="编辑本页笔记"
              onClick={() => onEditPage(pageExpanded)}><Pencil /></button>
          </>}
        </header>
        {editor ? <Suspense fallback={<p className="muted-text" role="status">正在打开编辑器…</p>}>
          <RichNoteEditor label={`第 ${page} 页笔记内容`}
            draft={editor.draft} saving={editor.saving} focusRequest={editor.focusRequest}
            revealInline={editor.reveal} saveLabel="保存本页笔记" onChange={editor.onChange} onSave={editor.onSave} onCancel={editor.onCancel} />
        </Suspense> : pageNote && <MarginNoteContent note={pageNote} />}
      </article>}
    </div>
    {rows.map(({ note, top, offset }) => {
      const open = !note.collapsed
      const contentId = `page-note-${note.id}`
      return <div className="page-note-row" key={note.id} style={{ top }}>
        <button type="button" className="page-note-toggle" aria-label={open ? '隐藏笔记' : '显示笔记'}
          aria-expanded={open} aria-controls={open ? contentId : undefined} title={`${open ? '隐藏笔记' : '显示笔记'} · ${note.quote}`}
          data-note-target={note.id} onClick={() => onToggle(note)}>
          {open ? <Minus size={16} /> : <MessageSquare size={16} />}
        </button>
        {open && <MarginCommentCard note={note} contentId={contentId} offset={offset} onTogglePreview={onTogglePreview}
          onSave={onSaveComment} onRemove={onRemoveNote} />}
      </div>
    })}
  </aside>
}
