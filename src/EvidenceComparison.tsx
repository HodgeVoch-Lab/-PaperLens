import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Columns2, Sparkles } from 'lucide-react'
import { comparePapers, comparisonColumns, type GroundedComparisonRow } from './document-qa'
import { LibraryDialog } from './LibraryDialogs'
import MathText from './MathText'
import type { PageJump, Paper, ReadingStatus } from './types'

const defaultQuestion = '比较各篇论文的研究方法、评价指标和主要结论。'
const maxPapers = 5

type Props = {
  open: boolean
  papers: Paper[]
  currentPaper?: Paper
  status?: ReadingStatus
  onClose: () => void
  onOpenSettings: () => void
  onLocate: (paper: Paper, target: PageJump) => void
  onReadSideBySide: (primary: Paper, secondary: Paper) => void
}

export default function EvidenceComparison({ open, papers, currentPaper, status, onClose, onOpenSettings, onLocate,
  onReadSideBySide }: Props) {
  const [selection, setSelection] = useState<string[]>()
  const [filter, setFilter] = useState('')
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState<{ question: string; rows: GroundedComparisonRow[] }>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const request = useRef<AbortController | undefined>(undefined)
  const ids = selection ?? (currentPaper ? [currentPaper.id] : [])
  const selected = ids.flatMap((id) => {
    const paper = papers.find((item) => item.id === id)
    return paper ? [paper] : []
  })
  const displayed = papers.filter((paper) => paper.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const online = status?.mode === 'ai'
  const working = Boolean(progress)

  useEffect(() => () => request.current?.abort(), [])

  function choose(id: string) {
    setSelection(selected.some((paper) => paper.id === id) ? selected.filter((paper) => paper.id !== id).map((paper) => paper.id) :
      [...selected.map((paper) => paper.id), id].slice(0, maxPapers))
  }

  function cancel() {
    request.current?.abort()
    request.current = undefined
    setProgress('')
  }

  function close() {
    cancel()
    onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!online || selected.length < 2 || request.current) return
    const controller = new AbortController()
    const prompt = question.trim() || defaultQuestion
    request.current = controller
    setProgress('正在读取所选文献…')
    setError('')
    setResult(undefined)
    try {
      const rows = await comparePapers(selected, prompt, controller.signal, (label) => {
        if (!controller.signal.aborted) setProgress(label)
      })
      if (!controller.signal.aborted) setResult({ question: prompt, rows })
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '论文对照失败，请重试。')
    } finally {
      if (request.current === controller) {
        request.current = undefined
        setProgress('')
      }
    }
  }

  if (!open) return null

  return <LibraryDialog title="多篇论文证据对照" className="evidence-dialog" busy={false} onClose={close}>
    <form className="evidence-form" onSubmit={(event) => void submit(event)}>
      <fieldset disabled={working}>
        <legend>选择 2–5 篇文献（已选 {selected.length} 篇）</legend>
        <input type="search" aria-label="筛选对照文献" placeholder="按文献名称筛选" value={filter}
          onChange={(event) => setFilter(event.target.value)} />
        <div className="evidence-papers">
          {displayed.map((paper) => {
            const checked = selected.some(({ id }) => id === paper.id)
            return <label key={paper.id}>
              <input type="checkbox" checked={checked} disabled={!checked && selected.length >= maxPapers}
                onChange={() => choose(paper.id)} /><span>{paper.name}</span>
            </label>
          })}
          {!displayed.length && <p className="muted-text">没有匹配的文献。</p>}
        </div>
      </fieldset>
      <label>关注的问题（选填）
        <textarea rows={2} maxLength={1000} value={question} disabled={working}
          placeholder="例如：两篇论文如何验证方法的有效性？" onChange={(event) => setQuestion(event.target.value)} />
      </label>
      <div className="evidence-actions">
        {online ? <p className="muted-text">每篇最多发送 6 段相关原文给 AI。</p> : <p className="muted-text">
          {status?.backendUnavailable ? '精读服务暂时无法连接。' : '论文证据对照需要配置 AI。'}
        </p>}
        {working && <button type="button" className="light-button" onClick={cancel}>停止</button>}
        {!online && <button type="button" className="light-button" onClick={() => { close(); onOpenSettings() }}>AI 设置</button>}
        <button type="submit" className="dark-button" disabled={!online || working || selected.length < 2}>
          <Sparkles size={16} />生成证据对照
        </button>
      </div>
    </form>
    {working && <p className="muted-text evidence-status" role="status">{progress}</p>}
    {error && <p className="annotation-error" role="alert">{error}</p>}
    {result && <>
      <div className="evidence-result-heading">
        <p>{result.question}</p>
        {result.rows.length === 2 && result.rows.every((row) => papers.some((paper) => paper.id === row.paper.id)) &&
          <button className="light-button" type="button" onClick={() => {
            close()
            onReadSideBySide(result.rows[0].paper, result.rows[1].paper)
          }}><Columns2 size={16} />并排阅读这两篇</button>}
      </div>
      <div className="evidence-table-wrap" tabIndex={0} aria-label="对照结果，可横向滚动" role="region">
        <table className="evidence-table" aria-label="论文证据对照结果">
          <thead><tr><th scope="col">文献</th>{comparisonColumns.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
          <tbody>{result.rows.map(({ paper, warning, cells }) => <tr key={paper.id}>
            <th scope="row">{paper.name}{warning && <small>{warning}</small>}</th>
            {comparisonColumns.map(({ key }) => {
              const claim = cells[key]
              return <td key={key}>{claim ? <>
                <p><MathText text={claim.text} /></p>
                <ul className="assistant-citations" aria-label="原文出处">
                  {claim.citations.map(({ quote, target }) => <li key={`${target.page}-${target.text?.start}`}>
                    <button type="button" className="light-button assistant-citation"
                      disabled={!papers.some((item) => item.id === paper.id)}
                      onClick={() => { close(); onLocate(paper, target) }}>
                      <strong>第 {target.page} 页</strong><span>{quote}</span>
                    </button>
                  </li>)}
                </ul>
              </> : <span className="muted-text">未找到依据</span>}</td>
            })}
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </LibraryDialog>
}
