import { useMemo } from 'react'
import katex from 'katex'

export default function MathFormula({ source, displayMode }: { source: string; displayMode: boolean }) {
  const html = useMemo(() => {
    if (source.length > 1800) return
    try {
      return katex.renderToString(source, { displayMode, output: 'mathml',
        trust: false, strict: 'ignore', maxExpand: 160, maxSize: 10, throwOnError: true })
    } catch {
      return undefined
    }
  }, [source, displayMode])
  return html ? <span className={displayMode ? 'math-display' : 'math-inline'} dangerouslySetInnerHTML={{ __html: html }} /> :
    <code className={displayMode ? 'math-display math-fallback' : 'math-fallback'}>{source}</code>
}
