import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Download, PackageOpen, X } from 'lucide-react'
import { DocumentTransferError } from './document-transfer'
import { folderOptions, folderTrail, LibraryChangeError, libraryRootName } from './library-folders'
import type { FolderDetails, LibraryFolder, Paper, PaperDetails } from './types'
import { zoteroItemUrl } from './zotero'

type Folders = ReadonlyMap<string, LibraryFolder>

export function LibraryDialog({ title, busy, onClose, children, className = '' }: {
  title: string; busy: boolean; onClose: () => void; children: ReactNode; className?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { element?.close() }
  }, [])
  return <dialog className={`metadata-dialog library-dialog ${className}`} ref={dialog} aria-labelledby={titleId}
    onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
    <div className="entry-top"><h2 id={titleId}>{title}</h2>
      <button type="button" className="icon-button" aria-label="关闭窗口" onClick={onClose} disabled={busy}><X /></button>
    </div>
    {children}
  </dialog>
}

export function FolderDestination({ folders, exclude, label, value, onChange, disabled }: {
  folders: Folders; exclude?: string; label: string; value: string | null; onChange: (id: string | null) => void; disabled: boolean
}) {
  return <label>{label}<select value={value ?? ''} onChange={(event) => onChange(event.target.value || null)} disabled={disabled}>
    <option value="">{libraryRootName}（根目录）</option>
    {folderOptions(folders, exclude).map(({ id, path }) => <option key={id} value={id}>{path}</option>)}
  </select></label>
}

function useLibraryMutation(onClose: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function commit(action: () => Promise<void>, fallback: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      onClose()
    } catch (cause) {
      setError(cause instanceof LibraryChangeError || cause instanceof DocumentTransferError ? cause.message : fallback)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, commit }
}

export type ShareFormat = 'page' | 'bundle'

export function PaperShareDialog({ paper, onExport, onClose }: {
  paper: Paper; onExport: (format: ShareFormat) => Promise<void>; onClose: () => void
}) {
  const { busy, error, commit } = useLibraryMutation(onClose)
  return <LibraryDialog title="分享文献" busy={busy} onClose={onClose}>
    <p className="share-document-title">{paper.name}</p>
    <div className="share-options">
      <div>
        <button type="button" className="dark-button" disabled={busy}
          onClick={() => void commit(() => onExport('page'), '无法导出分享网页，请重试。')}>
          <Download size={16} />导出分享网页
        </button>
        <p className="muted-text">双击 HTML 就能在浏览器查看原文和按页整理的笔记。</p>
      </div>
      <div>
        <button type="button" className="light-button" disabled={busy}
          onClick={() => void commit(() => onExport('bundle'), '无法导出文献包，请重试。')}>
          <PackageOpen size={16} />导出文献包
        </button>
        <p className="muted-text">导入另一台设备的 PaperLens，按原位置查看和编辑批注。</p>
      </div>
    </div>
    {busy && <p className="muted-text" role="status">正在整理原文和笔记…</p>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
  </LibraryDialog>
}

function ConfirmLibraryDelete({ children, busy, onCancel, onConfirm }: {
  children: ReactNode; busy: boolean; onCancel: () => void; onConfirm: () => void
}) {
  return <div className="confirm-delete"><p>{children}</p>
    <div className="entry-actions">
      <button type="button" className="light-button" onClick={onCancel} disabled={busy}>取消</button>
      <button type="button" className="danger-button" onClick={onConfirm} disabled={busy}>确认删除</button>
    </div>
  </div>
}

export function PaperDetailsDialog({ paper, folders, onClose, onSave, onDelete }: {
  paper: Paper; folders: Folders; onClose: () => void; onSave: (changes: PaperDetails) => Promise<void>; onDelete: () => Promise<void>
}) {
  const [name, setName] = useState(paper.name)
  const [folderId, setFolderId] = useState(paper.folderId)
  const [tags, setTags] = useState(paper.tags.join('，'))
  const [confirming, setConfirming] = useState(false)
  const { busy, error, commit } = useLibraryMutation(onClose)

  function save(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    void commit(() => onSave({ name: name.trim(), folderId,
      tags: [...new Set(tags.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))] }), '无法保存文献信息。')
  }

  return <LibraryDialog title="文献信息" busy={busy} onClose={onClose}>
    {confirming ? <ConfirmLibraryDelete busy={busy} onCancel={() => setConfirming(false)}
      onConfirm={() => void commit(onDelete, '无法删除文献。')}>
      删除《{paper.name}》以及关联的批注、笔记、词汇和链接？
    </ConfirmLibraryDelete> : <form onSubmit={save}>
      <label>文献名称<input required maxLength={220} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} /></label>
      <FolderDestination label="文件夹" folders={folders} value={folderId} onChange={setFolderId} disabled={busy} />
      <label>标签<input maxLength={240} placeholder="使用逗号分隔多个标签" value={tags} disabled={busy} onChange={(event) => setTags(event.target.value)} /></label>
      {paper.zoteroKey && <a className="light-button zotero-source" href={zoteroItemUrl(paper.zoteroKey)}>在 Zotero 中定位原条目</a>}
      <div className="metadata-actions"><button className="delete-link" type="button" onClick={() => setConfirming(true)} disabled={busy}>删除文献</button>
        <button className="dark-button" disabled={busy || !name.trim()}>保存更改</button></div>
    </form>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
  </LibraryDialog>
}

export function FolderDetailsDialog({ folder, folders, initialParent, onClose, onSave, onDelete }: {
  folder?: LibraryFolder; folders: Folders; initialParent: string | null
  onClose: () => void; onSave: (changes: FolderDetails) => Promise<void>; onDelete?: () => Promise<void>
}) {
  const [name, setName] = useState(folder?.name ?? '')
  const [parentId, setParentId] = useState(folder ? folder.parentId : initialParent)
  const [confirming, setConfirming] = useState(false)
  const { busy, error, commit } = useLibraryMutation(onClose)
  const parentPath = folderTrail(folders, folder?.parentId).map((item) => item.name).join(' / ') || libraryRootName

  function save(event: FormEvent) {
    event.preventDefault()
    if (name.trim()) void commit(() => onSave({ name: name.trim(), parentId }), '无法保存文件夹。')
  }

  return <LibraryDialog title={folder ? '文件夹设置' : '新建文件夹'} busy={busy} onClose={onClose}>
    {confirming && onDelete ? <ConfirmLibraryDelete busy={busy} onCancel={() => setConfirming(false)}
      onConfirm={() => void commit(onDelete, '无法删除文件夹。')}>
      删除「{folder?.name}」？里面的文献和子文件夹会移到「{parentPath}」。
    </ConfirmLibraryDelete> : <form onSubmit={save}>
      <label>文件夹名称<input autoFocus required maxLength={70} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} /></label>
      <FolderDestination label="上级文件夹" folders={folders} value={parentId} exclude={folder?.id} onChange={setParentId} disabled={busy} />
      <div className="metadata-actions">
        {folder ? <button className="delete-link" type="button" onClick={() => setConfirming(true)} disabled={busy}>删除文件夹</button> :
          <button className="light-button" type="button" onClick={onClose} disabled={busy}>取消</button>}
        <button className="dark-button" disabled={busy || !name.trim()}>{folder ? '保存更改' : '创建文件夹'}</button>
      </div>
    </form>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
  </LibraryDialog>
}
