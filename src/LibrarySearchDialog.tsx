import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Search } from 'lucide-react'
import { LibraryDialog } from './LibraryDialogs'
import { libraryResultLimit, searchLibraryRecords, searchLibraryText, type LibraryHit, type LibraryScan } from './library-search'
import type { Note, Paper, Term } from './types'

type Props = {
  papers: Paper[]
  notes: Note[]
  terms: Term[]
  onOpenResult: (hit: LibraryHit) => void
  onClose: () => void
}

const emptyScan: LibraryScan = { hits: [], completed: 0, unreadable: 0, withoutText: 0, limited: false }

function hitLocation(hit: LibraryHit) {
  switch (hit.kind) {
    case 'title': return { key: hit.paper.id, label: '标题' }
    case 'text': return { key: `${hit.paper.id}-${hit.text.page}-${hit.text.start}`, label: `第 ${hit.text.page} 页` }
    case 'note': return { key: hit.note.id, label: `第 ${hit.note.page} 页` }
    case 'term': return { key: hit.term.id, label: `第 ${hit.term.page} 页` }
  }
}

export default function LibrarySearchDialog({ papers, notes, terms, onOpenResult, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [searched, setSearched] = useState('')
  const [scan, setScan] = useState<LibraryScan>(emptyScan)
  const [records, setRecords] = useState<ReturnType<typeof searchLibraryRecords>>()
  const [working, setWorking] = useState(false)
  const [stopped, setStopped] = useState(false)
  const [failed, setFailed] = useState(false)
  const current = useRef<AbortController | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => input.current?.focus())
    return () => {
      window.cancelAnimationFrame(frame)
      current.current?.abort()
    }
  }, [])

  function cancel() {
    current.current?.abort()
    current.current = undefined
    setWorking(false)
    setStopped(true)
  }

  async function search(event: FormEvent) {
    event.preventDefault()
    const term = query.trim()
    if (!term) return
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    setSearched(term)
    setScan(emptyScan)
    setRecords(searchLibraryRecords(papers, notes, terms, term))
    setWorking(true)
    setStopped(false)
    setFailed(false)
    try {
      await searchLibraryText(papers, term, controller.signal, (next) => {
        if (!controller.signal.aborted) setScan(next)
      })
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      if (current.current === controller) {
        current.current = undefined
        setWorking(false)
      }
    }
  }

  const groups = [
    { label: '文献标题', hits: records?.titles ?? [] },
    { label: '正文', hits: scan.hits },
    { label: '笔记和批注', hits: records?.annotations ?? [] },
    { label: '词汇', hits: records?.vocabulary ?? [] },
  ]
  const hasHits = groups.some(({ hits }) => hits.length)

  return <LibraryDialog title="全库搜索" className="library-search-dialog" busy={false} onClose={onClose}>
    <form className="library-search-form" onSubmit={(event) => void search(event)}>
      <input type="search" aria-label="全库关键词" placeholder="搜索文献正文、笔记和词汇" ref={input}
        value={query} maxLength={220} onChange={(event) => setQuery(event.target.value)} required />
      <button type="submit" className="dark-button" disabled={!query.trim()}><Search size={16} />搜索</button>
      {working && <button type="button" className="light-button" onClick={cancel}>停止</button>}
    </form>
    {failed && <p className="annotation-error" role="alert">搜索中断，请重试。</p>}
    {searched && !failed && <p className="muted-text library-search-status" role="status">
      {working ? `正在搜索「${searched}」 · 已检查 ${scan.completed} / ${papers.length} 份文献` :
        stopped ? `已停止搜索「${searched}」 · 显示已找到的结果` :
          hasHits ? `「${searched}」的搜索完成` : `未找到「${searched}」`}
    </p>}
    {(scan.withoutText > 0 || scan.unreadable > 0) && <p className="muted-text library-search-status">
      {scan.withoutText > 0 && `${scan.withoutText} 份文献没有可搜索文字，扫描件需先做 OCR。`}
      {scan.unreadable > 0 && `${scan.unreadable} 份文献的正文未能完整读取。`}
    </p>}
    <div className="library-search-results">
      {groups.filter(({ hits }) => hits.length).map(({ label, hits }) => <section key={label} aria-label={label}>
        <h3>{label}</h3>
        <ul className="entries">
          {hits.slice(0, libraryResultLimit).map((hit) => {
            const { key, label: location } = hitLocation(hit)
            return <li key={key}><button type="button" className="light-button library-search-result" onClick={() => onOpenResult(hit)}>
              <span><strong>{hit.paper.name}</strong><small>{location}</small></span>
              {hit.kind !== 'title' && <span>{hit.snippet}</span>}
            </button></li>
          })}
        </ul>
        {(hits.length > libraryResultLimit || (label === '正文' && scan.limited)) &&
          <p className="muted-text library-search-status">仅显示部分匹配，可输入更具体的关键词。</p>}
      </section>)}
    </div>
  </LibraryDialog>
}
