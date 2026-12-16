import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ListTree, Sparkles, X } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createOutline } from './outline'
import type { TextTarget } from './pdf'
import { providerName } from './reading'
import type { OutlineSection, PaperOutline, ReadingStatus } from './types'

type Props = {
  pdf: PDFDocumentProxy
  outline: PaperOutline | undefined
  status: ReadingStatus | undefined
  open: boolean
  height: number
  anchor: RefObject<HTMLButtonElement | null>
  target: TextTarget | undefined
  onClose: () => void
  onSelect: (section: OutlineSection) => void
  onSave: (outline: PaperOutline) => Promise<void>
  onOpenAiSettings: () => void
}

export default function ReaderOutline({ pdf, outline, status, open, height, anchor, target, onClose, onSelect, onSave, onOpenAiSettings }: Props) {
  const [progress, setProgress] = useState<number>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController>(undefined)
  const [position, setPosition] = useState({ left: 8, top: 0, width: 320 })
  const online = status?.mode === 'ai'
  const generating = progress !== undefined

  useEffect(() => () => pending.current?.abort(), [])

  useLayoutEffect(() => {
    const button = anchor.current
    const toolbar = button?.closest('.reader-toolbar')
    if (!open || !button || !toolbar) return
    function align() {
      const bar = toolbar!.getBoundingClientRect()
      const target = button!.getBoundingClientRect()
      const width = Math.min(350, bar.width - 16)
      const left = Math.max(8, Math.min(bar.width - width - 8, target.left - bar.left))
      setPosition({ left, width, top: target.bottom - bar.top + 5 })
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(toolbar)
    observer.observe(button)
    return () => observer.disconnect()
  }, [anchor, open])

  async function generate() {
    if (!online || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    const { signal } = controller
    setProgress(0)
    setError('')
    try {
      const next = await createOutline(pdf, signal, (page) => { if (!signal.aborted) setProgress(page) })
      if (signal.aborted) return
      setSaving(true)
      await onSave(next)
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : '无法生成或保存文献大纲，请重试。')
    } finally {
      if (pending.current === controller) {
        pending.current = undefined
        if (!signal.aborted) {
          setSaving(false)
          setProgress(undefined)
        }
      }
    }
  }

  function cancel() {
    pending.current?.abort()
    pending.current = undefined
    setProgress(undefined)
  }

  return <section className="outline-popover" id="reader-outline" hidden={!open} aria-labelledby="reader-outline-title"
    style={{ ...position, maxHeight: Math.max(160, Math.min(590, height - 16)) }}
    onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
    <header className="outline-header">
      <h2 id="reader-outline-title"><ListTree size={17} />文献大纲</h2>
      <button type="button" className="icon-button" aria-label="关闭文献大纲" onClick={onClose}><X /></button>
    </header>
    <div className="outline-body">
      {outline && <ul className="outline-list">
        {outline.sections.map((section) => <li key={`${section.page}-${section.start}`} data-level={section.level}>
          <button type="button" title={section.anchor} onClick={() => onSelect(section)}
            aria-current={target?.source === 'outline' && target.page === section.page && target.start === section.start ? 'location' : undefined}>
            <span>{section.title}</span><small>第 {section.page} 页</small>
          </button>
        </li>)}
      </ul>}
      {Boolean(outline?.pagesWithoutText) && <p className="muted-text">{outline?.pagesWithoutText} 页没有可提取的文字。</p>}
      {!outline && !generating && <p className="muted-text">识别章节和小节，点击标题跳转到 PDF 原文。</p>}
      {generating && <p className="muted-text" role="status">{saving ? '正在保存大纲…' : `正在提取文字和识别章节… ${progress} / ${pdf.numPages} 页`}</p>}
      {error && <div className="translation-error" role="alert"><p>{error}</p></div>}
      {online && !generating && <p className="outline-disclosure">生成时会将 PDF 的文字节选发送给 {providerName(status.provider)}。</p>}
      {!online && !outline && status && <p className="muted-text">{status.backendUnavailable ? 'AI 后端未连接。' : '请先配置 AI 服务。'}</p>}
      <div className="outline-actions">
        {generating ? <button type="button" className="light-button" disabled={saving} onClick={cancel}>取消生成</button> :
          online ? <button type="button" className="dark-button" onClick={() => void generate()}>
            <Sparkles size={15} />{outline ? '重新生成' : 'AI 生成大纲'}
          </button> :
            status && <button type="button" className="light-button" onClick={onOpenAiSettings}>打开 AI 设置</button>}
      </div>
    </div>
  </section>
}
