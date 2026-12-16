import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  AudioLines, BookMarked, BookmarkPlus, BookOpen, ChevronDown, ChevronRight, ChevronUp, FlaskConical, Highlighter,
  Languages, MessageSquare, NotebookPen, PanelRightClose, Pencil, Plus, Share2, Sparkles, Trash2, Type, Underline, X,
} from 'lucide-react'
import AssistantQa from './AssistantQa'
import ExplanationNoteActions from './ExplanationNoteActions'
import ImageInterpretation from './ImageInterpretation'
import HighlightPalette from './HighlightPalette'
import MathText from './MathText'
import RichNoteBody from './RichNoteBody'
import { defaultHighlight, noteTitle, textNoteAnchor } from './annotations'
import { providerName } from './reading'
import type { Excerpt, HighlightColor, ImageSelection, MarkKind, Note, NoteDraft, PageJump, Paper, ReadingMode, ReadingResult, ReadingStatus, SaveAnswerNote, SaveExplanation, Term, TextMark } from './types'

export type Tab = 'translate' | 'notes' | 'terms' | 'ask'
const RichNoteEditor = lazy(() => import('./RichNoteEditor'))

function usesRichEditor(note: Note) {
  return note.kind === 'page-note' || note.kind === 'textbox' || (note.kind === 'comment' && Boolean(note.richText))
}

const tabs = [
  { key: 'translate', title: '翻译', icon: Languages },
  { key: 'ask', title: '问答', icon: Sparkles },
  { key: 'notes', title: '笔记', icon: NotebookPen },
  { key: 'terms', title: '词汇', icon: BookMarked },
] as const

const noteIcons = {
  highlight: Highlighter,
  underline: Underline,
  comment: MessageSquare,
  'page-note': NotebookPen,
  note: NotebookPen,
  translation: Languages,
  textbox: Type,
  drawing: Pencil,
}

function ExcerptPreview({ excerpt }: { excerpt: Excerpt }) {
  const [expandedExcerpt, setExpandedExcerpt] = useState<Excerpt>()
  const [overflows, setOverflows] = useState(false)
  const expanded = expandedExcerpt === excerpt
  const text = useRef<HTMLParagraphElement>(null)
  const contentId = useId()

  useLayoutEffect(() => {
    const paragraph = text.current
    if (!paragraph) return
    function measure() {
      const style = getComputedStyle(paragraph!)
      const previewHeight = parseFloat(style.lineHeight) * Number(style.getPropertyValue('--excerpt-preview-lines'))
      setOverflows(paragraph!.getBoundingClientRect().height > previewHeight + 0.5)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(paragraph)
    return () => observer.disconnect()
  }, [excerpt.text])

  return <>
    <blockquote className="excerpt-card" lang="en">
      <div id={contentId} className={`excerpt-preview${expanded ? '' : ' excerpt-preview-collapsed'}${overflows ? ' excerpt-preview-overflow' : ''}`}>
        <p ref={text}>{excerpt.text}</p>
      </div>
    </blockquote>
    {overflows && <button type="button" className="excerpt-toggle" aria-expanded={expanded} aria-controls={contentId}
      onClick={() => setExpandedExcerpt(expanded ? undefined : excerpt)}>
      {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}{expanded ? '收起原文' : '展开原文'}
    </button>}
  </>
}

type Props = {
  isOpen: boolean
  resizer: ReactNode
  tab: Tab
  paper: Paper | undefined
  papers: Paper[]
  excerpt: Excerpt | undefined
  imageSelection: ImageSelection | undefined
  onClearImage: () => void
  noteRequest: { excerpt: Excerpt } | undefined
  sample: boolean
  result: ReadingResult | undefined
  showingExplanation: boolean
  mode: ReadingMode
  status: ReadingStatus | undefined
  loading: boolean
  error: string
  notes: Note[]
  terms: Term[]
  onTab: (tab: Tab) => void
  onShareDocument?: () => void
  onLocateCitation: (target: PageJump) => void
  onClose: () => void
  onOpenAiSettings: () => void
  onRefreshStatus: () => void
  onExplain: () => void
  onRetry: () => void
  selectedMarks: TextMark[]
  highlightColor: HighlightColor
  onHighlightColor: (color: HighlightColor) => void
  onMark: (kind: MarkKind) => void
  translationSaved: boolean
  onSaveTranslation: () => Promise<void>
  onEditTranslation: (note: Note) => void
  onSaveExplanation: SaveExplanation
  onSaveAnswer: SaveAnswerNote
  onSaveNote: (draft: NoteDraft, excerpt?: Excerpt, previous?: Note) => Promise<boolean>
  onRemoveNote: (note: Note) => void
  onLocateNote: (note: Note) => void
  onSaveTerm: (translation: string) => Promise<boolean>
  onOpenAcademicTerms: () => void
  onRemoveTerm: (term: Term) => void
  onLocateTerm: (term: Term) => void
}

export default function Inspector(props: Props) {
  const { isOpen, resizer, tab, paper, papers, excerpt, imageSelection, onClearImage, noteRequest, sample, result, showingExplanation, mode, status, loading, error, notes, terms, onTab,
    onClose, onOpenAiSettings, onRefreshStatus, onExplain, onRetry, onMark, selectedMarks, highlightColor, onHighlightColor, translationSaved, onSaveTranslation,
    onEditTranslation, onSaveExplanation, onSaveAnswer, onSaveNote, onRemoveNote, onLocateNote, onSaveTerm, onRemoveTerm, onLocateTerm, onOpenAcademicTerms,
    onShareDocument, onLocateCitation } = props
  const [composer, setComposer] = useState<{ excerpt?: Excerpt; note?: Note }>()
  const [draft, setDraft] = useState('')
  const [richDraft, setRichDraft] = useState<NoteDraft>({ body: '' })
  const [termQuery, setTermQuery] = useState('')
  const [termDraft, setTermDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  const noteInput = useRef<HTMLTextAreaElement>(null)
  const contextText = excerpt?.context
  const translationModeLabel = mode === 'mock' ? '离线模拟' : providerName(result?.provider ?? status?.provider)
  const words = excerpt?.text.split(/\s+/).length ?? 0
  const explanation = showingExplanation && result?.mode === 'ai' ?
    [result.detail, result.grammar && `语法结构\n${result.grammar}`].filter(Boolean).join('\n\n') : ''
  const highlight = selectedMarks.find((mark) => mark.kind === 'highlight')
  const underlined = selectedMarks.some((mark) => mark.kind === 'underline')
  const saved = terms.some((term) => excerpt && term.paperId === excerpt.paperId &&
    term.page === excerpt.page && term.english.toLowerCase() === excerpt.text.toLowerCase() && term.context === excerpt.context)

  useEffect(() => { setTermDraft(undefined) }, [excerpt])
  useEffect(() => { setComposer(undefined); setDraft('') }, [paper?.id])
  useEffect(() => {
    if (noteRequest?.excerpt.paperId !== paper?.id || !noteRequest) return
    setComposer({ excerpt: noteRequest.excerpt })
    setDraft('')
  }, [noteRequest, paper?.id])
  useEffect(() => { if (composer) noteInput.current?.focus() }, [composer])

  function compose(selection?: Excerpt, note?: Note) {
    setComposer({ excerpt: selection, note })
    setDraft(note?.body ?? '')
    if (note && usesRichEditor(note)) setRichDraft({ body: note.body, richText: note.richText })
    onTab('notes')
  }

  async function saveNote(content: NoteDraft) {
    if (!content.body.trim() || !composer || busy) return
    setBusy(true)
    try {
      if (await onSaveNote({ ...content, body: content.body.trim() }, composer.excerpt, composer.note)) {
        setComposer(undefined)
        setDraft('')
        setRichDraft({ body: '' })
      }
    } finally {
      setBusy(false)
    }
  }

  async function saveTerm(event?: FormEvent) {
    event?.preventDefault()
    const translation = (termDraft ?? result?.translation)?.trim()
    if (!translation) {
      setTermDraft('')
      return
    }
    setBusy(true)
    try {
      if (await onSaveTerm(translation)) setTermDraft(undefined)
    } finally {
      setBusy(false)
    }
  }

  async function addTranslation() {
    if (busy) return
    setBusy(true)
    try {
      await onSaveTranslation()
    } finally {
      setBusy(false)
    }
  }

  const visibleTerms = terms.filter((term) => `${term.english} ${term.chinese} ${term.context}`.toLowerCase().includes(termQuery.trim().toLowerCase()))
  return <aside id="inspector-panel" className={`inspector${isOpen ? ' drawer-open' : ''}`} aria-label="翻译与笔记">
    <div className="inspector-title"><span className="inspector-icon"><Sparkles size={16} /></span><h2>精读助手</h2>
      <button className="icon-button close-drawer" aria-label="关闭精读助手" onClick={onClose}><PanelRightClose /></button>
    </div>
    <nav className="inspector-tabs" aria-label="精读工具" data-tab={tab}>
      {tabs.map(({ key, title, icon: Icon }) => <button key={key} className={tab === key ? 'tab-active' : ''} aria-pressed={tab === key}
        onClick={() => onTab(key)}><Icon size={16} strokeWidth={1.7} />{title}</button>)}
    </nav>
    <div className="inspector-body">
      <AssistantQa key={paper?.id ?? 'workspace'} active={tab === 'ask'} status={status} paperId={paper?.id}
        source={imageSelection ?? (sample ? undefined : excerpt)} notes={notes} onSaveAnswer={onSaveAnswer}
        onOpenSettings={onOpenAiSettings} onRefreshStatus={onRefreshStatus} onLocateCitation={onLocateCitation} />
      {imageSelection && <ImageInterpretation key={imageSelection.id} active={tab === 'translate'} selection={imageSelection}
        status={status} onClear={onClearImage} onOpenAiSettings={onOpenAiSettings} onSaveExplanation={onSaveExplanation} onAsk={() => onTab('ask')} />}
      {tab === 'translate' && !imageSelection && (excerpt ? <>
        <div className="selection-top"><h3>选中原文</h3><span className="selection-type">{words === 1 ? '单词' : words <= 5 ? '术语 / 短语' : '句段'} · 第 {excerpt.page} 页</span></div>
        <ExcerptPreview excerpt={excerpt} />
        <div className="translation-heading"><h3><Languages size={16} />中文释义</h3><span className={`mode-badge ${mode}`}>{mode === 'mock' ? <FlaskConical size={12} /> : <Sparkles size={12} />}
          {translationModeLabel}</span></div>
        {loading ? <p className="muted-text" role="status">正在处理选区…</p> : error ? <div className="translation-error" role="alert">
          <p>{error}</p><button className="light-button" onClick={onRetry}>重试翻译</button>
        </div> : result && <div className="translation-card" aria-live="polite">
          {result.translation && <strong className={words <= 5 ? 'term-translation' : 'sentence-translation'}><MathText text={result.translation} /></strong>}
          {result.detail && <p><MathText text={result.detail} /></p>}
          {result.grammar && <div className="grammar"><h4>语法结构</h4><p><MathText text={result.grammar} /></p></div>}
          {!!explanation && !sample && !!excerpt.rects.length && <ExplanationNoteActions
            onSave={(destination) => onSaveExplanation(destination, textNoteAnchor(excerpt), explanation)} />}
        </div>}
        {!!excerpt.rects.length && result?.translation && !loading && <button type="button" className="dark-button insert-translation"
          disabled={busy || translationSaved} onClick={() => void addTranslation()}><Languages size={16} />
          {translationSaved ? '译文已加入页面' : '将译文加入原文下方'}</button>}
        <div className="interpret-actions">
          <button className="light-button explain-button" disabled={loading} onClick={onExplain}><Sparkles size={15} />专业解释</button>
          <button className="light-button" disabled={saved || busy} onClick={() => void saveTerm()}><BookmarkPlus size={16} />{saved ? '已收录' : '加入词汇库'}</button>
        </div>
        {termDraft !== undefined && <form className="term-form" onSubmit={saveTerm}>
          <label>中文释义<input required value={termDraft} onChange={(event) => setTermDraft(event.target.value)} maxLength={2000} placeholder="输入中文释义" /></label>
          <div className="entry-actions"><button className="light-button" type="button" onClick={() => setTermDraft(undefined)}>取消</button><button className="dark-button" disabled={busy}>保存词汇</button></div>
        </form>}
        {contextText && <div className="context-section"><h3><AudioLines size={15} />原文上下文</h3><p lang="en">{contextText}</p></div>}
        {!sample && !!excerpt.rects.length && <div className="annotation-tools">
          <h3>标注文献</h3>
          <div className="annotation-buttons">
            <button className="light-button" onClick={() => onMark('highlight')}><Highlighter size={16} />{highlight ? '取消高亮' : '高亮'}</button>
            <button className="light-button" onClick={() => onMark('underline')}><Underline size={16} />{underlined ? '取消下划线' : '下划线'}</button>
            <button className="light-button" onClick={() => compose(excerpt)}><MessageSquare size={16} />写页边笔记</button>
          </div>
          <HighlightPalette color={highlight ? highlight.color ?? defaultHighlight : highlightColor} select={onHighlightColor} />
        </div>}
      </> : <div className="inspector-empty"><span><Languages size={24} /></span><h3>选择一段英文</h3><p>在 PDF 中选中单词或句子，查看中文释义、专业解释，或将选区保存为批注。</p>
        <span className={`mode-badge ${mode}`}>{translationModeLabel}</span></div>)}

      {tab === 'notes' && <>
        <div className="collection-heading"><h3>文献笔记 <small>{notes.length}</small></h3>
          <div className="collection-actions">
            <button type="button" className="light-button" aria-haspopup="dialog" title="导出原文和笔记"
              disabled={!onShareDocument} onClick={onShareDocument}><Share2 size={15} />分享</button>
            <button className="light-button" disabled={!paper} onClick={() => compose()}><Plus size={16} />新建</button>
          </div>
        </div>
        {composer?.note && usesRichEditor(composer.note) ? <div className="note-form">
          <Suspense fallback={<p className="muted-text" role="status">正在打开编辑器…</p>}>
            <RichNoteEditor key={composer.note.id} label={composer.note.kind === 'textbox' ? '文本框内容' : '笔记内容'}
              textBox={composer.note.kind === 'textbox'} draft={richDraft} saving={busy} focusRequest={composer}
              saveLabel={composer.note.kind === 'textbox' ? '保存文本框' : '保存笔记'}
              onChange={setRichDraft} onSave={() => void saveNote(richDraft)} onCancel={() => setComposer(undefined)} />
          </Suspense>
        </div> : composer && <form className="note-form" onSubmit={(event) => { event.preventDefault(); void saveNote({ body: draft }) }}>
          <div className="entry-top"><strong>{composer.note ? '编辑笔记' : composer.excerpt ? '添加页边笔记' : '个人笔记'}</strong>
            <button type="button" className="icon-button" aria-label="取消编辑" onClick={() => setComposer(undefined)}><X /></button></div>
          {(composer.excerpt?.text || composer.note?.quote) && <blockquote>{composer.excerpt?.text || composer.note?.quote}</blockquote>}
          <textarea ref={noteInput} aria-label="笔记内容" placeholder="写下你的理解或问题…" required value={draft}
            maxLength={composer.note?.kind === 'comment' ? undefined : 8000} onChange={(event) => setDraft(event.target.value)} />
          <div className="entry-actions"><button className="dark-button" disabled={busy || !draft.trim()}>保存笔记</button></div>
        </form>}
        {!notes.length && !composer && <div className="inspector-empty"><span><NotebookPen size={24} /></span><h3>暂无笔记</h3><p>记录你的思考，或在选区上添加高亮、下划线和批注。</p></div>}
        <ul className="entries">
          {notes.map((note) => {
            const Icon = noteIcons[note.kind]
            const title = noteTitle(note)
            return <li className="entry-card" key={note.id}>
              <div className="entry-top"><button className="entry-locate" onClick={() => onLocateNote(note)}><Icon size={15} />{title} · 第 {note.page} 页 <ChevronRight size={14} /></button>
                <div className="entry-icon-actions">{(note.kind === 'note' || note.kind === 'comment' || note.kind === 'page-note' || note.kind === 'textbox') &&
                  <button className="icon-button" aria-label={note.kind === 'textbox' ? '编辑文本框' : '编辑笔记'} onClick={() => compose(undefined, note)}><Pencil /></button>}
                  {note.kind === 'translation' && <button type="button" className="icon-button" aria-label="编辑页内译文"
                    onClick={() => onEditTranslation(note)}><Pencil /></button>}
                  <button className="icon-button" aria-label={`删除${title}`} onClick={() => onRemoveNote(note)}><Trash2 /></button></div>
              </div>
              {note.quote && !note.savedAnswerIds?.length && <blockquote lang={note.anchorKind === 'image' ? undefined : 'en'}>{note.quote}</blockquote>}
              {note.body && <RichNoteBody body={note.body} richText={note.richText} />}
            </li>
          })}
        </ul>
      </>}
      {tab === 'terms' && <>
        <div className="collection-heading"><h3>个人词汇库 <small>{terms.length}</small></h3>
          <button type="button" className="light-button" onClick={onOpenAcademicTerms}>学术术语库</button></div>
        {!!terms.length && <input className="term-search" aria-label="搜索词汇库" placeholder="搜索英文、中文或上下文" value={termQuery} onChange={(event) => setTermQuery(event.target.value)} />}
        {!terms.length && <div className="inspector-empty"><span><BookOpen size={24} /></span><h3>暂无词汇</h3><p>在翻译面板点击「加入词汇库」，保存术语、释义和原文上下文。</p></div>}
        {!!terms.length && !visibleTerms.length && <p className="muted-text">没有找到匹配的词汇。</p>}
        <ul className="entries">
          {visibleTerms.map((term) => <li className="entry-card" key={term.id}>
            <div className="entry-top"><strong lang="en">{term.english}</strong><button className="icon-button" aria-label="删除词汇"
              onClick={() => onRemoveTerm(term)}><Trash2 /></button></div>
            <p className="term-chinese">{term.chinese}</p>
            <blockquote lang="en">{term.context}</blockquote>
            <button className="entry-locate source-link" onClick={() => onLocateTerm(term)}><BookOpen size={14} />
              <span>{papers.find((item) => item.id === term.paperId)?.name} · 第 {term.page} 页</span><ChevronRight size={14} /></button>
          </li>)}
        </ul>
      </>}
    </div>
    <div className="inspector-footer"><span className="status-dot" />{status?.mode === 'ai'
      ? `${providerName(status.provider)} · ${status.model ?? 'AI 服务'}`
      : status?.backendUnavailable ? 'AI 后端未连接 · 离线模拟' : '模拟模式 · 不需要 API 密钥'}</div>
    {resizer}
  </aside>
}
