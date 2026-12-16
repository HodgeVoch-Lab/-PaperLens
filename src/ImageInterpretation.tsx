import { useEffect, useRef, useState } from 'react'
import { Languages, MessageSquare, Sparkles, X } from 'lucide-react'
import ExplanationNoteActions from './ExplanationNoteActions'
import MathText from './MathText'
import { providerName, readingService } from './reading'
import type { ImageAction, ImageReadingResult, ImageSelection, ReadingStatus, SaveExplanation } from './types'

type Props = {
  active: boolean
  selection: ImageSelection
  status: ReadingStatus | undefined
  onClear: () => void
  onOpenAiSettings: () => void
  onSaveExplanation: SaveExplanation
  onAsk: () => void
}

export default function ImageInterpretation({ active, selection, status, onClear, onOpenAiSettings, onSaveExplanation, onAsk }: Props) {
  const [reading, setReading] = useState<{ action: ImageAction; result: ImageReadingResult }>()
  const result = reading?.result
  const [pending, setPending] = useState<ImageAction>()
  const [error, setError] = useState('')
  const request = useRef<AbortController>(undefined)
  const online = status?.mode === 'ai'
  useEffect(() => () => request.current?.abort(), [])

  async function interpret(action: ImageAction) {
    if (!online || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(action)
    setError('')
    try {
      const response = await readingService.interpretImage(selection.image, action, controller.signal)
      if (!controller.signal.aborted) setReading({ action, result: response })
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '图片识别失败，请重试。')
    } finally {
      if (request.current === controller) {
        request.current = undefined
        if (!controller.signal.aborted) setPending(undefined)
      }
    }
  }

  function cancel() {
    request.current?.abort()
    request.current = undefined
    setPending(undefined)
  }

  return <section className="image-interpretation" hidden={!active} aria-label="图片选区">
    <div className="selection-top">
      <h3>图片选区</h3><span className="selection-type">第 {selection.page} 页</span>
      <button type="button" className="icon-button" aria-label="清除图片选区" title="清除图片选区" onClick={onClear}><X /></button>
    </div>
    <div className="image-selection-preview"><img src={selection.image} alt={`第 ${selection.page} 页的框选预览`} /></div>
    {online ? <>
      <p className="muted-text">操作时只将这个图片选区发送给 {providerName(status.provider)}。</p>
      <div className="interpret-actions">
        <button type="button" className="dark-button" disabled={Boolean(pending)} onClick={() => void interpret('translate')}>
          <Languages size={15} />翻译图片
        </button>
        <button type="button" className="light-button" disabled={Boolean(pending)} onClick={() => void interpret('explain')}>
          <Sparkles size={15} />解释图片
        </button>
        <button type="button" className="light-button" onClick={onAsk}><MessageSquare size={15} />用图片提问</button>
        {pending && <button type="button" className="light-button" onClick={cancel}>取消</button>}
      </div>
    </> : <>
      <p className="muted-text">{status?.backendUnavailable ? 'AI 后端未连接，请检查服务状态。' : status ? '图片翻译需要支持视觉的 AI 服务。' : '正在检测 AI 服务…'}</p>
      {status && <button type="button" className="light-button" onClick={onOpenAiSettings}>打开 AI 设置</button>}
    </>}
    {pending && <p className="muted-text" role="status">{pending === 'translate' ? '正在识别并翻译图片…' : '正在解释图片…'}</p>}
    {error && <div className="translation-error" role="alert"><p>{error}</p></div>}
    {result && <div className="image-reading-result" aria-live="polite">
      {result.text && <div><h4>识别原文</h4><p>{result.text}</p></div>}
      {result.translation && <div><h4>中文译文</h4><p><MathText text={result.translation} /></p></div>}
      {result.detail && <div><h4>解释与识别提示</h4><p><MathText text={result.detail} /></p>
        {!pending && reading?.action === 'explain' && <ExplanationNoteActions onSave={(destination) => onSaveExplanation(destination, {
          paperId: selection.paperId, page: selection.page, rects: [selection.rect],
          anchorKind: 'image', quote: result.text.trim() || '图片选区',
        }, result.detail)} />}
      </div>}
    </div>}
  </section>
}
