import { useEffect, useState } from 'react'
import { Download, ExternalLink, RefreshCw } from 'lucide-react'
import { FolderDestination, LibraryDialog } from './LibraryDialogs'
import { readZoteroLibrary, zoteroItemUrl, zoteroPaperId, type ZoteroLibrary, type ZoteroPdf } from './zotero'
import type { LibraryFolder, Paper } from './types'

type Props = {
  papers: Paper[]
  folders: ReadonlyMap<string, LibraryFolder>
  initialFolder: string | null
  onImport: (document: ZoteroPdf, instance: string, folderId: string | null) => Promise<void>
  onOpen: (paper: Paper) => void
  onClose: () => void
}

const pageSize = 40

function collectionPath(collection: ZoteroLibrary['collections'][number], collections: ZoteroLibrary['collections']) {
  const names = [collection.name]
  const visited = new Set([collection.key])
  let parent = collection.parentCollection
  while (parent && !visited.has(parent)) {
    visited.add(parent)
    const match = collections.find(({ key }) => key === parent)
    if (!match) break
    names.unshift(match.name)
    parent = match.parentCollection
  }
  return names.join(' / ')
}

export default function ZoteroImportDialog({ papers, folders, initialFolder, onImport, onOpen, onClose }: Props) {
  const [library, setLibrary] = useState<ZoteroLibrary>()
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState('')
  const [collection, setCollection] = useState('')
  const [destination, setDestination] = useState(initialFolder)
  const [visible, setVisible] = useState(pageSize)
  const [importing, setImporting] = useState<string>()
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    void readZoteroLibrary(controller.signal).then((data) => {
      if (controller.signal.aborted) return
      setLibrary(data)
      setCollection((current) => data.collections.some(({ key }) => key === current) ? current : '')
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '无法连接 Zotero。')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [attempt])

  async function importDocument(document: ZoteroPdf) {
    if (!library || importing) return
    setImporting(document.key)
    setError('')
    try {
      await onImport(document, library.instance, destination)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'PDF 导入失败，请重试。')
    } finally {
      setImporting(undefined)
    }
  }

  const needle = query.trim().toLocaleLowerCase()
  const matches = library?.documents.filter((document) =>
    (!collection || document.collections.includes(collection)) &&
    [document.title, document.filename, document.authors, ...document.tags].some((value) =>
      value.toLocaleLowerCase().includes(needle)),
  ) ?? []
  const collections = library?.collections.map((item) => ({ ...item, path: collectionPath(item, library.collections) }))
    .sort((a, b) => a.path.localeCompare(b.path, 'zh')) ?? []
  const imported = new Map(papers.map((paper) => [paper.id, paper]))

  return <LibraryDialog title="从 Zotero 导入" className="library-search-dialog zotero-dialog" busy={Boolean(importing)} onClose={onClose}>
    <p className="muted-text">从 Zotero 的「我的文库」复制 PDF、标题和标签到 PaperLens。</p>
    <div className="library-search-form">
      <input type="search" aria-label="搜索 Zotero 文献" placeholder="搜索标题、作者或标签" value={query} maxLength={220}
        onChange={(event) => { setQuery(event.target.value); setVisible(pageSize) }} disabled={!library || Boolean(importing)} />
      <button type="button" className="light-button" disabled={loading || Boolean(importing)} onClick={() => {
        setLoading(true)
        setLibrary(undefined)
        setError('')
        setVisible(pageSize)
        setAttempt((current) => current + 1)
      }}><RefreshCw size={16} />刷新文献</button>
    </div>
    {library && <div className="zotero-filters">
      <label>Zotero 分类<select value={collection} disabled={Boolean(importing)} onChange={(event) => {
        setCollection(event.target.value)
        setVisible(pageSize)
      }}>
        <option value="">全部分类</option>
        {collections.map(({ key, path }) => <option key={key} value={key}>{path}</option>)}
      </select></label>
      <FolderDestination label="导入到 PaperLens" folders={folders} value={destination}
        onChange={setDestination} disabled={Boolean(importing)} />
    </div>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
    {loading && <p className="muted-text" role="status">正在读取 Zotero 的 PDF 附件…</p>}
    {library && <p className="muted-text library-search-status" role="status">
      {importing ? '正在导入 PDF…' : matches.length ? `找到 ${matches.length} 个 PDF 附件` :
        library.documents.length ? '未找到匹配的 PDF 附件。' : '「我的文库」中还没有 PDF 附件。'}
    </p>}
    {library && <div className="library-search-results">
      <ul className="entries">
        {matches.slice(0, visible).map((document) => {
          const saved = imported.get(zoteroPaperId(library.instance, document.key))
          return <li className="zotero-document" key={document.key}>
            <div><strong>{document.title}</strong>
              <small>{[document.authors, document.filename].filter(Boolean).join(' · ')}</small>
            </div>
            <div className="zotero-document-actions">
              <a className="light-button zotero-source" href={zoteroItemUrl(document.key)} title="在 Zotero 中定位附件"
                aria-label={`在 Zotero 中定位 ${document.title}`}><ExternalLink size={16} /></a>
              {saved ? <button type="button" className="light-button" disabled={Boolean(importing)}
                onClick={() => onOpen(saved)}>打开已导入文献</button> :
                <button type="button" className="dark-button" disabled={Boolean(importing)}
                  onClick={() => void importDocument(document)}><Download size={16} />导入 PDF</button>}
            </div>
          </li>
        })}
      </ul>
      {matches.length > visible && <button type="button" className="light-button"
        onClick={() => setVisible((count) => count + pageSize)}>显示更多</button>}
    </div>}
  </LibraryDialog>
}
