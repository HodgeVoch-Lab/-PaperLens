import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { LibraryDialog } from './LibraryDialogs'
import type { AcademicTerm } from './types'

type Props = {
  terms: AcademicTerm[]
  onSave: (english: string, chinese: string, previousId?: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClose: () => void
}

export default function AcademicTermsDialog({ terms, onSave, onDelete, onClose }: Props) {
  const [draft, setDraft] = useState<{ id?: string; english: string; chinese: string }>()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string>()
  const [error, setError] = useState('')
  const needle = query.trim().toLowerCase()
  const visible = [...terms].sort((a, b) => a.english.localeCompare(b.english))
    .filter(({ english, chinese }) => `${english} ${chinese}`.toLowerCase().includes(needle))

  async function apply(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      setDraft(undefined)
      setRemoving(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法保存术语，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (draft) void apply(() => onSave(draft.english, draft.chinese, draft.id))
  }

  return <LibraryDialog title="自定义学术术语库" className="library-search-dialog academic-terms-dialog" busy={busy} onClose={onClose}>
    <p className="muted-text">首选译法会用于划词翻译和本页翻译。</p>
    <div className="library-search-form">
      <input type="search" aria-label="搜索学术术语" placeholder="搜索英文术语或中文译法" value={query}
        onChange={(event) => setQuery(event.target.value)} />
      <button type="button" className="light-button" disabled={busy} onClick={() => {
        setError('')
        setRemoving(undefined)
        setDraft({ english: '', chinese: '' })
      }}><Plus size={16} />添加术语</button>
    </div>
    {draft && <form className="academic-term-form" onSubmit={save}>
      <label>英文术语<input required maxLength={120} autoFocus value={draft.english} disabled={busy}
        onChange={(event) => setDraft({ ...draft, english: event.target.value })} /></label>
      <label>首选中文译法<input required maxLength={180} value={draft.chinese} disabled={busy}
        onChange={(event) => setDraft({ ...draft, chinese: event.target.value })} /></label>
      <div className="entry-actions">
        <button type="button" className="light-button" disabled={busy} onClick={() => { setDraft(undefined); setError('') }}>取消</button>
        <button className="dark-button" disabled={busy || !draft.english.trim() || !draft.chinese.trim()}>保存术语</button>
      </div>
    </form>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
    {!visible.length && !draft && <p className="muted-text">{terms.length ? '没有匹配的术语。' : '还没有自定义术语。'}</p>}
    <ul className="entries">
      {visible.map((term) => <li className="entry-card" key={term.id}>
        <div className="entry-top"><strong lang="en">{term.english}</strong>
          <div className="entry-actions">
            <button type="button" className="icon-button" aria-label={`编辑 ${term.english}`} disabled={busy}
              onClick={() => { setRemoving(undefined); setError(''); setDraft(term) }}><Pencil size={16} /></button>
            <button type="button" className="icon-button" aria-label={`删除 ${term.english}`} disabled={busy}
              onClick={() => { setDraft(undefined); setError(''); setRemoving(term.id) }}><Trash2 size={16} /></button>
          </div>
        </div>
        <p className="term-chinese">{term.chinese}</p>
        {removing === term.id && <div className="entry-actions">
          <button type="button" className="light-button" disabled={busy} onClick={() => setRemoving(undefined)}>取消</button>
          <button type="button" className="danger-button" disabled={busy} onClick={() => void apply(() => onDelete(term.id))}>确认删除</button>
        </div>}
      </li>)}
    </ul>
  </LibraryDialog>
}
