import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { Languages, Trash2, Type, X } from 'lucide-react'
import type { NoteDraft } from './types'

const RichNoteEditor = lazy(() => import('./RichNoteEditor'))

type Props = {
  kind: 'textbox' | 'translation'
  page: number
  initial?: NoteDraft
  quote?: string
  onSave: (draft: NoteDraft) => Promise<boolean>
  onDelete?: () => Promise<boolean>
  onClose: () => void
}

export default function AnnotationTextDialog({ kind, page, initial, quote, onSave, onDelete, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const [draft, setDraft] = useState<NoteDraft>(() => ({ body: initial?.body ?? '', richText: initial?.richText }))
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const translation = kind === 'translation'
  const label = translation ? '页内译文' : '文本框'
  const Icon = translation ? Languages : Type

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    input.current?.focus()
    return () => { element?.close() }
  }, [])

  async function save() {
    if (!draft.body.trim() || busy) return
    setBusy(true)
    if (await onSave({ ...draft, body: draft.body.trim() })) onClose()
    else {
      setError(`无法保存${label}，请重试。`)
      setBusy(false)
    }
  }

  async function deleteBox() {
    if (busy || !onDelete) return
    setBusy(true)
    if (await onDelete()) onClose()
    else {
      setError(`无法删除${label}，请重试。`)
      setBusy(false)
    }
  }

  const deleteAction = onDelete && <button type="button" className="light-button annotation-delete"
    onClick={() => { setConfirmDelete(true); setError('') }} disabled={busy}><Trash2 size={15} />删除{label}</button>

  return <dialog className="metadata-dialog annotation-text-dialog" ref={dialog} aria-labelledby={titleId}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
    <div className="entry-top"><h2 id={titleId}><Icon size={18} />{initial ? `编辑${label}` : `插入${label}`}</h2>
      <button type="button" className="icon-button" aria-label={`关闭${label}编辑`} onClick={onClose} disabled={busy}><X /></button>
    </div>
    {confirmDelete && <div className="confirm-delete">
      <p>删除第 {page} 页的{translation ? '这条译文' : '这个文本框'}？</p>
      <div className="entry-actions">
        <button type="button" className="light-button" onClick={() => { setConfirmDelete(false); setError('') }} disabled={busy}>取消</button>
        <button type="button" className="danger-button" onClick={() => void deleteBox()} disabled={busy}>确认删除</button>
      </div>
    </div>}
    <div hidden={confirmDelete}>
      {translation ? <form onSubmit={(event) => { event.preventDefault(); void save() }}>
        {quote && <blockquote lang="en">{quote}</blockquote>}
        <label>译文内容
          <textarea ref={input} value={draft.body} required rows={5} disabled={busy}
            onChange={(event) => setDraft({ body: event.target.value })} placeholder="输入修改后的译文…" />
        </label>
        <div className="entry-actions">
          {deleteAction}
          <button type="button" className="light-button" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="dark-button" disabled={busy || !draft.body.trim()}>保存译文</button>
        </div>
      </form> : <Suspense fallback={<p role="status">正在打开编辑器…</p>}>
        <RichNoteEditor label="文本框内容" textBox actions={deleteAction} draft={draft} saving={busy} focusRequest={dialog}
          saveLabel="保存文本框" onChange={setDraft} onSave={() => void save()} onCancel={onClose} />
      </Suspense>}
    </div>
    {error && <p className="annotation-error" role="alert">{error}</p>}
  </dialog>
}
