import { scanPaperText } from './library-text'
import { readingService } from './reading'
import type { AiTurn, ComparisonDimension, DocumentClaim, DocumentPassage, PageJump, Paper } from './types'

const passageLength = 1200
const overlap = 160
const passageLimit = 10
const stopWords = new Set('the and for from this that these those what when where which who whom whose why how can could does did with into about find summarize explain according please result results paper document study'.split(' '))
const noEvidence = '没有找到足以回答此问题的原文依据。'
export const comparisonColumns: { key: ComparisonDimension; label: string }[] = [
  { key: 'method', label: '研究方法' },
  { key: 'metrics', label: '评价指标' },
  { key: 'conclusion', label: '主要结论' },
]

type Passage = Omit<DocumentPassage, 'id'> & { start: number }
type RankedPassage = Passage & { score: number }
export type GroundedClaim = { text: string; citations: { quote: string; target: PageJump }[] }

function searchTerms(question: string, expanded: string[]) {
  const literals = question.match(/[\p{Script=Han}]{2,}|[a-z][a-z0-9._-]{2,}/giu) ?? []
  return [...new Set([...expanded, ...literals].map((term) => term.trim().toLowerCase().replace(/\s+/g, ' ')))]
    .filter((term) => term.length >= 2 && !stopWords.has(term)).slice(0, 36)
}

function passageScore(text: string, terms: string[]) {
  const normalized = text.toLowerCase().replace(/\s+/g, ' ')
  return terms.reduce((score, term) => {
    const first = normalized.indexOf(term)
    if (first < 0) return score
    const weight = 1 + Math.min(term.length, 28) / 10
    return score + weight + (normalized.indexOf(term, first + term.length) >= 0 ? weight / 3 : 0)
  }, 0)
}

function* pagePassages(page: number, text: string): Generator<Passage> {
  for (let offset = 0; offset < text.length;) {
    let end = Math.min(offset + passageLength, text.length)
    if (end < text.length) {
      const breakAt = Math.max(text.lastIndexOf('\n', end - 1), text.lastIndexOf(' ', end - 1))
      if (breakAt > end - 140) end = breakAt + 1
    }
    const part = text.slice(offset, end)
    const content = part.trim()
    if (content) yield { page, text: content, start: offset + part.length - part.trimStart().length }
    if (end === text.length) break
    offset = end - overlap
  }
}

async function findPassages(id: string, question: string, loadKeywords: () => Promise<string[]>,
  signal: AbortSignal, progress: (label: string) => void, limit: number) {
  const requestedPages = new Set(Array.from(question.matchAll(/第\s*(\d+)\s*页|\bpage\s+(\d+)\b/giu),
    (match) => Number(match[1] ?? match[2])))
  let keywords: string[] | undefined
  const firstPassages: Passage[] = []
  const ranked: RankedPassage[] = []
  const samples: Passage[] = []

  progress('正在提取文献文字…')
  await scanPaperText(id, signal, async (page, text, pageCount) => {
    if (!text.trim()) return
    if (!keywords) {
      keywords = searchTerms(question, await loadKeywords())
    }
    if (page === 1 || page % 8 === 0 || page === pageCount) progress(`正在检索全文 · ${page} / ${pageCount}`)
    const samplePage = page === 1 || page === pageCount || (page - 1) % Math.max(1, Math.ceil(pageCount / 8)) === 0
    let firstOnPage = true
    for (const passage of pagePassages(page, text)) {
      if (firstPassages.length <= limit) firstPassages.push(passage)
      if (firstOnPage && samplePage) samples.push(passage)
      firstOnPage = false
      const score = passageScore(passage.text, keywords) + (requestedPages.has(page) ? 100 : 0)
      if (score > 0) {
        ranked.push({ ...passage, score })
        ranked.sort((a, b) => b.score - a.score)
        if (ranked.length > limit) ranked.pop()
      }
    }
  })
  signal.throwIfAborted()

  const candidates: Passage[] = firstPassages.length <= limit ? firstPassages : [...ranked, ...samples]
  const selected = candidates.filter((item, index) => candidates.findIndex((other) =>
    other.page === item.page && other.start === item.start) === index).slice(0, limit)
  selected.sort((a, b) => a.page - b.page || a.start - b.start)
  return selected
}

function requestPassages(selected: Passage[]) {
  return selected.map(({ text, page }, index) => ({ id: index + 1, text, page }))
}

function groundClaim(claim: DocumentClaim, selected: Passage[]): GroundedClaim | null {
  const citations = claim.citations.flatMap(({ id, quote }) => {
    const passage = selected[id - 1]
    const offset = passage?.text.indexOf(quote) ?? -1
    return passage && quote && offset >= 0
      ? [{ quote, target: { page: passage.page, text: { start: passage.start + offset, length: quote.length } } }] : []
  })
  return citations.length === claim.citations.length && citations.length > 0 ? { text: claim.text, citations } : null
}

export async function askWholeDocument(id: string, question: string, history: AiTurn[], signal: AbortSignal,
  progress: (label: string) => void) {
  const selected = await findPassages(id, question, async () => {
    progress('正在分析问题中的检索词…')
    return (await readingService.documentKeywords(question, signal, history)).terms
  }, signal, progress, passageLimit)
  if (!selected.length) throw new Error('这份文献没有可提取的文字。扫描件需要先进行 OCR。')

  progress('正在生成回答并核对引文…')
  const reply = await readingService.askDocument(question, requestPassages(selected), signal, history)
  const claims = reply.claims.map((claim) => groundClaim(claim, selected)).filter((claim) => claim !== null)
  const insufficientEvidence = reply.insufficientEvidence || claims.length < reply.claims.length || !claims.length
  return {
    provider: reply.provider,
    answer: claims.length ? claims.map(({ text }) => text).join('\n\n') : noEvidence,
    document: { claims, insufficientEvidence },
  }
}

export type GroundedComparisonRow = {
  paper: Paper
  warning?: string
  cells: Record<ComparisonDimension, GroundedClaim | null>
}

export async function comparePapers(papers: Paper[], question: string, signal: AbortSignal, progress: (label: string) => void) {
  let expandedTerms: Promise<string[]> | undefined
  const rows: GroundedComparisonRow[] = []
  const sources: Passage[][] = []
  const scopedQuestion = `${question}\n同时寻找研究方法、实验设计、评价指标、主要结果和结论。`
  for (const paper of papers) {
    signal.throwIfAborted()
    const label = `第 ${rows.length + 1} / ${papers.length} 篇`
    let passages: Passage[] = []
    let warning: string | undefined
    try {
      passages = await findPassages(paper.id, scopedQuestion, () => {
        if (!expandedTerms) {
          progress('正在分析对照问题…')
          expandedTerms = readingService.documentKeywords(scopedQuestion, signal).then(({ terms }) => terms)
        }
        return expandedTerms
      }, signal, (message) => progress(`${label} · ${message}`), 6)
      if (!passages.length) warning = '没有可提取文字，扫描件需先做 OCR。'
    } catch {
      signal.throwIfAborted()
      if (expandedTerms) await expandedTerms
      warning = '无法读取这篇文献的正文。'
    }
    rows.push({ paper, warning, cells: { method: null, metrics: null, conclusion: null } })
    sources.push(passages)
  }
  signal.throwIfAborted()
  if (sources.every((passages) => !passages.length)) return rows

  progress('正在生成对照并核对原文引文…')
  const documents = sources.map((passages, index) => ({ id: index + 1, passages: requestPassages(passages) }))
  const reply = await readingService.compareDocuments(question, documents, signal)
  return rows.map((row, index) => {
    const match = reply.rows.find(({ document }) => document === index + 1)
    if (!match) return row
    for (const { key } of comparisonColumns) {
      const claim = match[key]
      row.cells[key] = claim ? groundClaim(claim, sources[index]) : null
    }
    return row
  })
}
