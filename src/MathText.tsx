import { lazy, Suspense, useMemo } from 'react'

const MathFormula = lazy(() => import('./MathFormula'))

const mathTokens = /(?<!\\)\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$([^$]+?)\$(?!\$)/g

function restoreCommands(source: string) {
  return source
    .replace(/\u0008(?=(?:eta|inom|egin|ar|oldsymbol)\b)/g, '\\b')
    .replace(/\u000c(?=(?:rac|orall)\b)/g, '\\f')
    .replace(/\t(?=(?:heta|imes|ext|an|au|ilde|op)\b)/g, '\\t')
    .replace(/\r(?=(?:ho|ight|angle|Vert)\b)/g, '\\r')
    .replace(/\n(?=(?:u|abla|eq|ot|ewline)\b)/g, '\\n')
}

export default function MathText({ text }: { text: string }) {
  const parts = useMemo(() => {
    const content = []
    let end = 0
    for (const match of text.matchAll(mathTokens)) {
      const start = match.index
      content.push(text.slice(end, start))
      end = start + match[0].length
      const source = restoreCommands(match[1] ?? match[2] ?? match[3] ?? match[4]).trim()
      const displayMode = match[1] !== undefined || match[2] !== undefined
      const fallback = <code className={displayMode ? 'math-display math-fallback' : 'math-fallback'}>{source}</code>
      content.push(<Suspense key={start} fallback={fallback}>
        <MathFormula source={source} displayMode={displayMode} />
      </Suspense>)
    }
    content.push(text.slice(end))
    return content
  }, [text])
  return <>{parts}</>
}
