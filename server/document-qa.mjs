export const maxDocumentPassages = 10
export const maxPassageLength = 1300
export const maxComparisonBytes = 144_000
const comparisonDimensions = ['method', 'metrics', 'conclusion']

export function validDocumentPassages(passages) {
  return Array.isArray(passages) && passages.length > 0 && passages.length <= maxDocumentPassages &&
    passages.every((item, index) => item?.id === index + 1 && Number.isSafeInteger(item.page) && item.page > 0 &&
      typeof item.text === 'string' && item.text.length <= maxPassageLength && Boolean(item.text.trim()))
}

export function validComparisonDocuments(documents) {
  return Array.isArray(documents) && documents.length >= 2 && documents.length <= 5 &&
    documents.some((document) => document?.passages?.length > 0) &&
    documents.every((document, index) => document?.id === index + 1 && Array.isArray(document.passages) &&
      document.passages.length <= 6 && (!document.passages.length || validDocumentPassages(document.passages)))
}

export function documentMessages(input, rules, keywords) {
  const instruction = keywords
    ? '为当前问题提取适合在科研文献中检索的关键词和短语，同时提供中文和可能对应的英文术语。用前面的问题理解追问。优先具体方法、指标、对象、图表编号和核心术语。只返回 JSON 对象 {"terms":["关键词","English phrase"]}，最多 16 项，每项不超过 80 个字符。'
    : '只根据给你的文献片段用简体中文回答。此前的问题或回答只用于理解追问，不能充当证据。每条结论必须附上一处或多处支持它的逐字原文摘录。引文必须是同一个片段中连续的原文，不得翻译、改写或用省略号拼接。把文中说明和推断分开，推断标明依据。按 JSON 格式返回 {"claims":[{"text":"有依据的回答要点","citations":[{"id":1,"quote":"支持该要点的原文摘录"}]}],"insufficientEvidence":false}。id 为输入片段的编号。最多八条，找不到依据时不要作答，返回 {"claims":[],"insufficientEvidence":true}。若只能回答一部分，列出能核实的要点并将 insufficientEvidence 设为 true。'
  const question = input.question.trim()
  const history = input.history ?? []
  const payload = keywords ? { question, previousQuestions: history.map((turn) => turn.question) } :
    { question, history, passages: input.passages }
  return [
    { role: 'system', content: `${rules} ${instruction}` },
    { role: 'user', content: JSON.stringify(payload) },
  ]
}

export function documentKeywords(result) {
  if (!Array.isArray(result?.terms)) return undefined
  return [...new Set(result.terms.flatMap((term) =>
    typeof term === 'string' && term.trim() && term.trim().length <= 80 ? [term.trim()] : []))].slice(0, 16)
}

export function comparisonMessages(input, rules) {
  return [
    { role: 'system', content: `${rules} 围绕用户的问题，用给出的片段独立比较每篇论文。每份文献返回一行，document 是输入的文献编号。method 表示研究方法，metrics 表示评价指标，conclusion 表示主要结论。每格最多120个中文字符，必须附同篇论文中的一至两条连续逐字原文，不能改写或用省略号拼接。引文的 id 是这一篇论文内的片段编号。片段无法支持该格时返回 null，不借用其他文献的证据。只返回 JSON 对象，例如 {"rows":[{"document":1,"method":{"text":"比较结果","citations":[{"id":1,"quote":"支持结果的连续原文"}]},"metrics":null,"conclusion":null}]}。` },
    { role: 'user', content: JSON.stringify({ question: input.question.trim(), documents: input.documents }) },
  ]
}

function locateQuote(text, quote) {
  if (typeof quote !== 'string') return undefined
  const literal = quote.trim()
  if (literal.length < 6 || literal.length > 500) return undefined
  if (text.includes(literal)) return literal
  // PDF extraction may insert line breaks where the model copied a single space.
  const words = literal.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return text.match(new RegExp(words.join('\\s+'), 'u'))?.[0]
}

function verifiedClaim(claim, passages, textLimit, citationLimit) {
  const text = typeof claim?.text === 'string' ? claim.text.trim().slice(0, textLimit) : ''
  if (!text || !Array.isArray(claim?.citations)) return null
  const citations = []
  for (const citation of claim.citations.slice(0, citationLimit)) {
    const original = passages.find((passage) => passage.id === citation?.id)
    const quote = original && locateQuote(original.text, citation.quote)
    if (!quote) return null
    if (!citations.some((item) => item.id === citation.id && item.quote === quote)) citations.push({ id: citation.id, quote })
  }
  return citations.length ? { text, citations } : null
}

export function verifiedDocumentAnswer(result, passages) {
  if (!Array.isArray(result?.claims) || typeof result.insufficientEvidence !== 'boolean') return undefined
  const candidates = result.claims.slice(0, 8)
  const claims = candidates.map((claim) => verifiedClaim(claim, passages, 1800, 6)).filter(Boolean)
  return { claims, insufficientEvidence: result.insufficientEvidence || claims.length < candidates.length || !claims.length }
}

export function verifiedComparison(result, documents) {
  if (!Array.isArray(result?.rows)) return undefined
  return documents.map(({ id, passages }) => {
    const row = result.rows.find((item) => item?.document === id)
    return { document: id, ...Object.fromEntries(comparisonDimensions.map((key) =>
      [key, verifiedClaim(row?.[key], passages, 460, 3)])) }
  })
}
