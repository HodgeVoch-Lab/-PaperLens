import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { BookOpen, ChevronDown, ChevronRight, Columns2, Ellipsis, FileText, Folder, FolderOpen, FolderPlus, Hash, LibraryBig, Link2, PackageOpen, PanelLeftClose, Plus, Presentation, Search, Table2, Upload } from 'lucide-react'
import { compareLibraryPapers, folderTrail, libraryRootName } from './library-folders'
import type { LibraryFolder, Paper, PaperDrop } from './types'

const paperDragType = 'application/x-paperlens-paper'
type DropIndicator = { id: string | null; position: 'before' | 'after' | 'inside' }

type Props = {
  papers: Paper[]
  folders: ReadonlyMap<string, LibraryFolder>
  expanded: ReadonlySet<string>
  folderId: string | null
  activeId: string | undefined
  isOpen: boolean
  importing: 'document' | 'presentation' | undefined
  resizer: ReactNode
  onSelect: (paper: Paper) => void
  onPlacePaper: (id: string, target: PaperDrop) => void
  onToggleFolder: (folder: LibraryFolder) => void
  onRoot: () => void
  onCreateFolder: () => void
  onManageFolder: (folder: LibraryFolder) => void
  onManagePaper: (paper: Paper) => void
  onClose: () => void
  onImport: () => void
  onImportTransfer: () => void
  onImportZotero: () => void
  onSearch: () => void
  onCompare: () => void
  onManageLinks: () => void
  onReadSideBySide: () => void
  onDrop: (files: File[]) => void
  onGlossary: () => void
}

export function Brand() {
  return <div className="brand"><img className="brand-icon" src={`${import.meta.env.BASE_URL}paperlens.png?v=3`} width={32} height={32} alt="" /><span>PaperLens</span></div>
}

export default function Library({ papers, folders, expanded, folderId, activeId, isOpen, importing, resizer, onSelect, onToggleFolder, onRoot,
  onCreateFolder, onManageFolder, onManagePaper, onClose, onImport, onImportTransfer, onImportZotero, onSearch, onCompare, onManageLinks, onReadSideBySide,
  onDrop, onPlacePaper, onGlossary }: Props) {
  const [all, setAll] = useState(false)
  const [tag, setTag] = useState('')
  const [dragging, setDragging] = useState(false)
  const draggedPaper = useRef<string>(undefined)
  const [moving, setMoving] = useState<string>()
  const [indicator, setIndicator] = useState<DropIndicator>()
  const tags = [...new Set(papers.flatMap((paper) => paper.tags))].sort((a, b) => a.localeCompare(b, 'zh'))
  const activeTag = tags.includes(tag) ? tag : ''
  const flat = all || Boolean(activeTag)
  const destination = (folderId ? folders.get(folderId)?.name : undefined) ?? libraryRootName
  const documents = useMemo(() => [...papers].sort((a, b) => b.openedAt - a.openedAt || b.addedAt - a.addedAt), [papers])
  const contents = useMemo(() => {
    const grouped = new Map<string | null, { folders: LibraryFolder[]; papers: Paper[] }>()
    function at(id: string | null) {
      let group = grouped.get(id)
      if (!group) { group = { folders: [], papers: [] }; grouped.set(id, group) }
      return group
    }
    const ordered = [...folders.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh'))
    for (const folder of ordered) at(folder.parentId).folders.push(folder)
    for (const paper of documents) at(paper.folderId).papers.push(paper)
    for (const group of grouped.values()) group.papers.sort(compareLibraryPapers)
    return grouped
  }, [folders, documents])

  function openRoot(allDocuments: boolean) {
    setAll(allDocuments)
    setTag('')
    onRoot()
  }

  function drop(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    setDragging(false)
    setTag('')
    if (!importing) onDrop(Array.from(event.dataTransfer.files))
  }

  function startPaperDrag(event: DragEvent<HTMLElement>, id: string) {
    event.dataTransfer.setData(paperDragType, id)
    event.dataTransfer.effectAllowed = 'move'
    draggedPaper.current = id
    setMoving(id)
  }

  function endPaperDrag() {
    draggedPaper.current = undefined
    setMoving(undefined)
    setIndicator(undefined)
  }

  function canMove(event: DragEvent<HTMLElement>, siblingId?: string) {
    return draggedPaper.current && draggedPaper.current !== siblingId && event.dataTransfer.types.includes(paperDragType)
  }

  function previewDrop(event: DragEvent<HTMLElement>, id: string | null, position: DropIndicator['position']) {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setIndicator((current) => current?.id === id && current.position === position ? current : { id, position })
  }

  function leaveTarget(event: DragEvent<HTMLElement>, id: string | null) {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setIndicator((current) => current?.id === id ? undefined : current)
  }

  function positionAt(event: DragEvent<HTMLElement>) {
    const row = event.currentTarget.getBoundingClientRect()
    return event.clientY - row.top < row.height / 2 ? 'before' : 'after'
  }

  function placePaper(event: DragEvent<HTMLElement>, target: PaperDrop) {
    if (!canMove(event, target.sibling?.id)) return
    event.preventDefault()
    const id = event.dataTransfer.getData(paperDragType)
    if (id === draggedPaper.current) onPlacePaper(id, target)
    endPaperDrag()
  }

  function folderDropEvents(id: string | null) {
    return flat ? {} : {
      'data-drop-position': indicator?.id === id ? indicator.position : undefined,
      onDragOver: (event: DragEvent<HTMLElement>) => { if (canMove(event)) previewDrop(event, id, 'inside') },
      onDragLeave: (event: DragEvent<HTMLElement>) => leaveTarget(event, id),
      onDrop: (event: DragEvent<HTMLElement>) => placePaper(event, { folderId: id }),
    }
  }

  function renderPaper(paper: Paper, depth: number) {
    const path = flat ? folderTrail(folders, paper.folderId).map(({ name }) => name).join(' / ') : ''
    return <li key={paper.id} className="library-row" style={{ marginInlineStart: Math.min(depth, 4) * 11 }}
      data-moving={moving === paper.id ? true : undefined} data-drop-position={indicator?.id === paper.id ? indicator.position : undefined}
      onDragOver={flat ? undefined : (event) => { if (canMove(event, paper.id)) previewDrop(event, paper.id, positionAt(event)) }}
      onDragLeave={flat ? undefined : (event) => leaveTarget(event, paper.id)}
      onDrop={flat ? undefined : (event) => placePaper(event, { folderId: paper.folderId, sibling: { id: paper.id, position: positionAt(event) } })}>
      <button className={`paper-item${paper.id === activeId ? ' paper-active' : ''}`} type="button" draggable={!flat}
        onDragStart={flat ? undefined : (event) => startPaperDrag(event, paper.id)} onDragEnd={endPaperDrag}
        aria-current={paper.id === activeId ? 'true' : undefined} onClick={() => onSelect(paper)} title={paper.name}>
        <span className="pdf-file-icon">{paper.format === 'ppt' || paper.format === 'pptx' ?
          <Presentation size={18} strokeWidth={1.65} /> : <FileText size={18} strokeWidth={1.65} />}</span>
        <span className="paper-item-copy"><strong>{paper.name}</strong><small>
          {paper.format && paper.format !== 'pdf' && `${paper.format.toUpperCase()} · `}{paper.pageCount} 页{path && ` · ${path}`}
        </small></span>
      </button>
      <button className="icon-button library-manage" type="button" aria-label={`管理文献 ${paper.name}`} title="文献设置"
        onClick={() => onManagePaper(paper)}><Ellipsis size={16} /></button>
    </li>
  }

  function renderFolder(folder: LibraryFolder, depth: number): ReactNode {
    const open = expanded.has(folder.id)
    const children = contents.get(folder.id)
    return <li key={folder.id}>
      <div className="library-row" style={{ marginInlineStart: Math.min(depth, 4) * 11 }} {...folderDropEvents(folder.id)}>
        <button className={`folder-button library-folder${folderId === folder.id ? ' filter-active' : ''}`} type="button"
          aria-expanded={open} onClick={() => onToggleFolder(folder)} title={folder.name}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {open ? <FolderOpen size={17} /> : <Folder size={17} />}
          <span>{folder.name}</span><small>{(children?.folders.length ?? 0) + (children?.papers.length ?? 0)}</small>
        </button>
        <button className="icon-button library-manage" type="button" aria-label={`管理文件夹 ${folder.name}`} title="文件夹设置"
          onClick={() => onManageFolder(folder)}><Ellipsis size={16} /></button>
      </div>
      {open && (children ? <ul className="library-tree" aria-label={`${folder.name}的内容`}>
        {children.folders.map((item) => renderFolder(item, depth + 1))}
        {children.papers.map((paper) => renderPaper(paper, depth + 1))}
      </ul> : <p className="library-empty folder-empty" style={{ marginInlineStart: Math.min(depth + 1, 4) * 11 }}>此文件夹为空。</p>)}
    </li>
  }

  const root = contents.get(null)
  const filtered = flat ? documents.filter((paper) => !activeTag || paper.tags.includes(activeTag)) : []

  return <aside id="library-panel" className={`library${isOpen ? ' drawer-open' : ''}${dragging ? ' drag-active' : ''}`} aria-label="文献目录"
    onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true) } }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }} onDrop={drop}>
    <div className="library-top"><Brand />
      <button className="icon-button close-drawer" aria-label="关闭文献目录" onClick={onClose}><PanelLeftClose /></button>
    </div>
    <div className="library-content">
      <button className="dark-button upload-button" disabled={Boolean(importing)} onClick={() => { setTag(''); onImport() }} title={`导入到${destination}`}>
        <Plus size={19} />{importing === 'presentation' ? '正在转换 PPT…' : importing ? '正在导入…' : '导入 PDF / PPT'}
      </button>
      <button type="button" className="light-button library-secondary-button" disabled={Boolean(importing)}
        onClick={() => { setAll(false); setTag(''); onImportTransfer() }}>
        <PackageOpen size={17} />导入文献包
      </button>
      <button type="button" className="light-button library-secondary-button" aria-haspopup="dialog" disabled={Boolean(importing)}
        onClick={() => { setAll(false); setTag(''); onImportZotero() }}><LibraryBig size={16} />从 Zotero 导入</button>
      <button type="button" className="light-button library-secondary-button" onClick={() => { setAll(false); setTag(''); onCreateFolder() }} title={`在${destination}新建文件夹`}>
        <FolderPlus size={17} />新建文件夹
      </button>
      <div className="library-group papers-group">
        <div className="library-view-actions">
          <button className={`folder-button${!flat && folderId === null ? ' filter-active' : ''}`} aria-pressed={!flat && folderId === null} {...folderDropEvents(null)}
            onClick={() => openRoot(false)}><FolderOpen size={17} /><span>{libraryRootName}</span></button>
          <button className={`icon-button library-view-button${all && !activeTag ? ' filter-active' : ''}`} aria-label="全部文献" title="全部文献"
            aria-pressed={all && !activeTag} onClick={() => openRoot(!(all && !activeTag))}><LibraryBig size={17} /></button>
        </div>
        {flat ? <ul className="library-tree" aria-label={activeTag ? '筛选结果' : '全部文献'}>{filtered.map((paper) => renderPaper(paper, 0))}</ul> :
          <ul className="library-tree" aria-label="文件夹与文献">
            {root?.folders.map((folder) => renderFolder(folder, 0))}{root?.papers.map((paper) => renderPaper(paper, 0))}
          </ul>}
        {(flat ? !filtered.length : !root) && <p className="library-empty">{flat ? '没有符合条件的文献。' : '文献库为空。'}</p>}
      </div>
      {!!tags.length && <div className="library-group">
        <div className="sidebar-label">标签</div>
        <div className="tag-list">{tags.map((name) => <button key={name} className={`tag${name === activeTag ? ' filter-active' : ''}`}
          aria-pressed={name === activeTag} onClick={() => { setAll(false); onRoot(); setTag(activeTag === name ? '' : name) }}><Hash size={12} />{name}</button>)}</div>
      </div>}
    </div>
    <div className="library-bottom" role="group" aria-label="文献工具">
      <button type="button" className="light-button" aria-haspopup="dialog" onClick={onSearch}><Search size={16} />全库搜索</button>
      <button type="button" className="light-button" aria-haspopup="dialog" onClick={onCompare}><Table2 size={16} />论文证据对照</button>
      <button type="button" className="light-button" aria-haspopup="dialog" onClick={onReadSideBySide}
        disabled={!activeId}><Columns2 size={16} />并排阅读</button>
      <button type="button" className="light-button" aria-haspopup="dialog" onClick={onManageLinks}><Link2 size={16} />链接管理器</button>
      <button className="folder-button" onClick={onGlossary}><BookOpen size={17} /><span>我的词汇库</span></button>
    </div>
    {dragging && <div className="drop-message"><Upload size={27} /><strong>拖放 PDF 或 PPT 到{destination}</strong></div>}
    {resizer}
  </aside>
}
