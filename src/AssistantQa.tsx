import { useEffect, useRef, useState, type FormEvent } from 'react'
import { BookOpen, FlaskConical, ListChecks, ScanText, Send, Sigma, Sparkles } from 'lucide-react'
import { askWholeDocument, type GroundedClaim } from './document-qa'
import ExplanationNoteActions from './ExplanationNoteActions'
import MathText from './MathText'
import { providerName, readingService } from './reading'
import { newId } from './storage'
import type { AiAnswer, ExplanationDestination, Note, PageJump, QuestionSource, ReadingStatus, SaveAnswerNote } from './types'

type Props = {
  active: boolean
  status: ReadingStatus | undefined
  source: QuestionSource | undefined
  paperId: string | undefined
  notes: Note[]
  onSaveAnswer: SaveAnswerNote
  onOpenSettings: () => void
  onRefreshStatus: () => void
  onLocateCitation: (target: PageJump) => void
}

type Turn = AiAnswer & {
  id: string
  question: string
  label: string
  source?: QuestionSource
  document?: { claims: GroundedClaim[]; insufficientEvidence: boolean }
}

const tasks = [
  { label: '总结要点', icon: ListChecks,
    prompt: '用中文分点总结所选原文的主旨、关键信息和必要限定条件。保留有意义的英文术语。' },
  { label: '解释公式', icon: Sigma,
    prompt: '解释选区及上下文中的公式，逐一说明每个符号、参数的含义与适用单位，并说明计算结果怎样解读。如果公式缺失或提取不完整，请指出缺失的内容。' },
  { label: '研究方法与结论', icon: FlaskConical,
    prompt: '提取选区有依据的研究方法与结论。按研究问题、数据或实验设计、方法、结果整理。明确说明哪些项目未在选区或上下文中交代。' },
  { label: '梳理术语', icon: BookOpen,
    prompt: '提取所选原文中的关键专业术语，给出英文、中文和在当前研究语境中的简明含义。' },
  { label: '分析局限', icon: ScanText,
    prompt: '根据选区查找研究局限和假设。区分作者明确提到的局限与根据选区作出的推断，并说明仍需查阅哪些信息。' },
]

export default function AssistantQa({ active, status, source, paperId, notes, onSaveAnswer, onOpenSettings, onRefreshStatus, onLocateCitation }: Props) {
  const [question, setQuestion] = useState('')
  const [includeSource, setIncludeSource] = useState(true)
  const [turns, setTurns] = useState<Turn[]>([])
  const [scopeOverride, setScopeOverride] = useState<{ source: QuestionSource | undefined; wholePaper: boolean }>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const current = useRef<AbortController | undefined>(undefined)
  const online = status?.mode === 'ai'
  const answer = turns.at(-1)
  const imageSource = source && 'image' in source ? source : undefined
  const wholePaper = Boolean(paperId) && (scopeOverride && scopeOverride.source === source ? scopeOverride.wholePaper : !source)
  const waiting = Boolean(progress)

  useEffect(() => () => current.current?.abort(), [])

  async function ask(prompt: string, label?: string) {
    if (!online || !prompt || current.current) return
    const controller = new AbortController()
    current.current = controller
    setProgress('正在生成回答…')
    setError('')
    const attached = includeSource && !wholePaper ? source : undefined
    try {
      const reply = wholePaper && paperId
        ? await askWholeDocument(paperId, prompt, turns, controller.signal, (label) => {
          if (!controller.signal.aborted) setProgress(label)
        })
        : await readingService.ask(prompt, attached, controller.signal, turns)
      if (!controller.signal.aborted) {
        const turn = { ...reply, id: newId(), question: prompt, label: label ?? prompt, source: attached }
        setTurns((previous) => [...previous, turn])
        if (!label) setQuestion('')
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '问答请求失败，请重试。')
    } finally {
      if (current.current === controller) {
        current.current = undefined
        setProgress('')
      }
    }
  }

  function renderAnswer(turn: Turn) {
    const attached = turn.source
    const savedDestinations: ExplanationDestination[] = notes.flatMap((note) =>
      (note.kind === 'page-note' || note.kind === 'comment') && note.savedAnswerIds?.includes(turn.id) ? [note.kind] : [])
    return <>
      <p className="assistant-asked">{turn.label}</p>
      {attached && <small>参考第 {attached.page} 页{'image' in attached ? '图片选区' : '选区'}</small>}
      {turn.document ? <>
        <small>基于当前文献</small>
        {turn.document.claims.map((claim, index) => <div key={index} className="assistant-claim">
          <p><MathText text={claim.text} /></p>
          <ul className="assistant-citations" aria-label="原文出处">
            {claim.citations.map(({ quote, target }) => <li key={`${target.page}-${target.text?.start}`}>
              <button type="button" className="light-button assistant-citation" onClick={() => onLocateCitation(target)}>
                <strong>第 {target.page} 页</strong><span>{quote}</span>
              </button>
            </li>)}
          </ul>
        </div>)}
        {turn.document.insufficientEvidence && <p className="muted-text">{turn.document.claims.length
          ? '其余内容没有找到足够的原文依据。' : turn.answer}</p>}
      </> : <p><MathText text={turn.answer} /></p>}
      {attached && <ExplanationNoteActions answer savedDestinations={savedDestinations}
        onSave={(destination) => onSaveAnswer(destination, { ...turn, source: attached })} />}
    </>
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void ask(question.trim())
  }

  function cancel() {
    current.current?.abort()
    current.current = undefined
    setProgress('')
  }

  return <section className="assistant-qa" hidden={!active} aria-label="AI 问答">
    <div className="selection-top">
      <h3>AI 问答</h3>
      <span className={`mode-badge${online ? ' ai' : ''}`}>
        {online ? providerName(status.provider) : status?.backendUnavailable ? '后端未连接' : status ? '待配置' : '正在检测'}
      </span>
    </div>
    {status && !online && <div className="assistant-connection">
      <p className="muted-text">{status.backendUnavailable
        ? '请确认 PaperLens 本机服务正在运行，并通过服务地址打开页面。'
        : '在 AI 设置中保存 DeepSeek API Key，即可开始提问。'}</p>
      <div>
        <button type="button" className="light-button" onClick={onOpenSettings}>打开 AI 设置</button>
        <button type="button" className="light-button" onClick={onRefreshStatus}>重新检测</button>
      </div>
    </div>}
    <div className="assistant-form">
      {paperId && <div className="assistant-source">
        <label><input type="checkbox" checked={wholePaper} disabled={waiting}
          onChange={(event) => setScopeOverride({ source, wholePaper: event.target.checked })} />全文问答（附出处）</label>
        {wholePaper && <p className="muted-text">检索当前文献，只发送相关原文片段给 AI。</p>}
      </div>}
      {source && !wholePaper && <div className="assistant-source">
        <label><input type="checkbox" checked={includeSource} disabled={waiting}
          onChange={(event) => setIncludeSource(event.target.checked)} />附上第 {source.page} 页{imageSource ? '图片选区' : '选区与上下文'}</label>
        {includeSource && ('image' in source ? <div className="image-selection-preview"><img src={source.image} alt={`第 ${source.page} 页的问答选区`} /></div> :
          <blockquote lang="en">{source.text}</blockquote>)}
      </div>}
      {!wholePaper && <div className="assistant-tasks" role="group" aria-label="选区分析">
        {tasks.map(({ label, prompt, icon: Icon }) => <button type="button" key={label} className="light-button"
          disabled={!online || !source || !includeSource || waiting} onClick={() => void ask(prompt, label)}>
          <Icon size={15} />{label}
        </button>)}
      </div>}
      {!wholePaper && online && (!source || !includeSource) &&
        <p className="muted-text">{source ? '附上选区后可使用快捷分析。' : '选中文字或框选图片后可使用快捷分析。'}</p>}
    </div>
    {turns.length > 1 && <details className="assistant-history">
      <summary>此前问答（{turns.length - 1}）</summary>
      {turns.slice(0, -1).map((turn) => <div className="assistant-answer" key={turn.id}>
        {renderAnswer(turn)}
      </div>)}
    </details>}
    {answer && <article className="assistant-answer" aria-label="AI 回答" aria-live="polite" key={answer.id}>
      <h4><Sparkles size={15} />{providerName(answer.provider ?? status?.provider)} 回答</h4>
      {renderAnswer(answer)}
    </article>}
    <form onSubmit={submit} className="assistant-form">
      <label className="assistant-question">
        {answer ? '继续追问' : '你的问题'}
        <textarea value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1200}
          disabled={!online || waiting} placeholder={answer ? '针对刚才的回答继续提问…' :
            wholePaper ? '例如：作者用什么方法验证结论？' : '这段原文的主要结论是什么？'} required />
      </label>
      <div className="entry-actions">
        {answer && <button type="button" className="light-button" disabled={waiting}
          onClick={() => { setTurns([]); setQuestion(''); setError('') }}>新对话</button>}
        {waiting && <button type="button" className="light-button" onClick={cancel}>取消</button>}
        <button type="submit" className="dark-button" disabled={!online || waiting || !question.trim()}><Send size={15} />{answer ? '追问' : '提问'}</button>
      </div>
    </form>
    {waiting && <p className="muted-text" role="status">{progress}</p>}
    {error && <div className="translation-error" role="alert"><p>{error}</p></div>}
  </section>
}
