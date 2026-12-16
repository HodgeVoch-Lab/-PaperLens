import { ArrowRight, CircleDot, Link2, Pencil, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { LibraryDialog } from './LibraryDialogs'
import type { DocumentLink, DocumentLinkSide, Paper } from './types'

type Props = {
  links: DocumentLink[]
  papers: Paper[]
  canPlace: boolean
  onClose: () => void
  onPlace: (side: DocumentLinkSide) => void
  onLocate: (link: DocumentLink, side: DocumentLinkSide) => void
  onRename: (id: string, name: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

type Edit = { id: string; name: string } | { id: string; remove: true }

export default function LinkManager({ links, papers, canPlace, onClose, onPlace, onLocate, onRename, onDelete }: Props) {
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const names = new Map(papers.map((paper) => [paper.id, paper.name]))
  const search = query.trim().toLowerCase()
  const visible = links.filter((link) => [link.name, names.get(link.start.paperId), link.start.quote,
    link.end && names.get(link.end.paperId), link.end?.quote].some((value) => value?.toLowerCase().includes(search)))
    .sort((a, b) => Number(Boolean(a.end)) - Number(Boolean(b.end)) || b.createdAt - a.createdAt)

  function changeEdit(next?: Edit) {
    setError('')
    setEdit(next)
  }

  async function save(action: () => Promise<void>, fallback: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      setEdit(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  function rename(event: FormEvent) {
    event.preventDefault()
    if (!edit || 'remove' in edit) return
    const name = edit.name.trim()
    if (name) void save(() => onRename(edit.id, name), '无法保存链接名称。')
  }

  function endpoint(link: DocumentLink, side: DocumentLinkSide) {
    const point = link[side]
    const label = side === 'start' ? '起点' : '终点'
    if (!point) return <div className="document-link-endpoint muted-text">待设置终点</div>
    const paper = names.get(point.paperId)
    return <button type="button" className="light-button document-link-endpoint" disabled={busy || paper === undefined}
      onClick={() => onLocate(link, side)}>
      <strong>{label} · 第 {point.page} 页</strong>
      <span>{paper ?? '文献已不可用'}</span>
      {point.quote && <small>{point.quote}</small>}
    </button>
  }

  return <LibraryDialog title="链接管理器" className="link-manager" busy={busy} onClose={onClose}>
    <div className="link-manager-placements">
      <button type="button" className="light-button" disabled={!canPlace || busy}
        onClick={() => onPlace('start')}><Link2 size={16} />在页面放置起点</button>
      <button type="button" className="light-button" disabled={!canPlace || busy || !links.some((link) => !link.end)}
        onClick={() => onPlace('end')}><CircleDot size={16} />在页面放置终点</button>
    </div>
    {!!links.length && <input className="link-manager-search" type="search" aria-label="搜索链接"
      placeholder="按链接名称、文献或选中文字搜索" value={query} disabled={busy}
      onChange={(event) => { setQuery(event.target.value); changeEdit() }} />}
    {!links.length && <p className="muted-text link-manager-empty">在文献页面右键建立链接起点，再到参考位置右键建立终点。</p>}
    {!!links.length && !visible.length && <p className="muted-text link-manager-empty">没有找到匹配的链接。</p>}
    {!!visible.length && <ul className="entries link-manager-list">
      {visible.map((link) => {
        const action = edit?.id === link.id ? edit : undefined
        return <li className="entry-card" key={link.id}>
          <header className="entry-top">
            <h3>{link.name}</h3>
            {!action && <div className="link-card-actions">
              <button type="button" className="icon-button" aria-label="重命名链接" title="重命名链接"
                disabled={busy} onClick={() => changeEdit({ id: link.id, name: link.name })}><Pencil size={16} /></button>
              <button type="button" className="icon-button" aria-label={link.end ? '删除链接' : '取消待设链接'} disabled={busy}
                title={link.end ? '删除链接' : '取消待设链接'} onClick={() => changeEdit({ id: link.id, remove: true })}><Trash2 size={16} /></button>
            </div>}
          </header>
          <div className="document-link-endpoints">
            {endpoint(link, 'start')}<ArrowRight size={16} aria-hidden="true" />{endpoint(link, 'end')}
          </div>
          {action && ('remove' in action ? <div className="confirm-delete">
            <p>删除「{link.name}」及页面上的圆点？</p>
            <div className="entry-actions">
              <button type="button" className="light-button" disabled={busy} onClick={() => changeEdit()}>取消</button>
              <button type="button" className="danger-button" disabled={busy}
                onClick={() => void save(() => onDelete(link.id), '无法删除链接。')}>确认删除</button>
            </div>
          </div> : <form className="link-rename-form" onSubmit={rename}>
            <label>链接名称<input autoFocus required maxLength={80} disabled={busy} value={action.name}
              onChange={(event) => setEdit({ ...action, name: event.target.value })} /></label>
            <div className="entry-actions">
              <button type="button" className="light-button" disabled={busy} onClick={() => changeEdit()}>取消</button>
              <button type="submit" className="dark-button" disabled={busy || !action.name.trim()}>保存名称</button>
            </div>
          </form>)}
        </li>
      })}
    </ul>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
  </LibraryDialog>
}
