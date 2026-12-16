import { matchedTerms, termKey } from './academic-terms'
import type { AcademicTerm, AiAnswer, AiProvider, AiSettings, AiTurn, ComparisonDocument, ComparisonRow, DocumentAnswer, DocumentPassage, Excerpt, ImageAction, ImageReadingResult, OutlineEntry, OutlineSource, QuestionSource, ReadingMode, ReadingResult, ReadingStatus } from './types'

export const sampleExcerpt: Excerpt = {
  paperId: 'paperlens-demo',
  page: 1,
  text: 'mutual information',
  context: 'This note introduces entropy and mutual information, two quantities that describe how much we can learn from observing a signal.',
  rects: [],
}

const entries: Record<string, [string, string]> = {
  'mutual information': ['互信息', '衡量两个变量之间共享的信息量。观测其中一个变量后，对另一个变量的不确定性减少得越多，互信息就越大。'],
  'information theory': ['信息论', '研究信息的度量、传输和处理的学科，通常用概率刻画不确定性。'],
  entropy: ['熵', '衡量随机变量的平均不确定性。对于固定数量的结果，各结果等概率时的熵最高。'],
  'conditional entropy': ['条件熵', '在已知相关变量之后，目标变量仍然具有的平均不确定性。'],
  uncertainty: ['不确定性', '观测结果之前，对一个随机变量可能取值的未知程度。'],
  observation: ['观测；观测结果', '通过测量获得的值，可用来推断相关变量。'],
  signal: ['信号', '承载或表达信息的观测量，例如随时间变化的电压。'],
  communication: ['通信', '通过信道将信息从信源传到接收端的过程。'],
  independent: ['相互独立的', '在概率模型中，知道其中一个变量的值不会改变对另一个变量的概率判断。'],
  'channel capacity': ['信道容量', '在给定信道模型和约束下，信息能够可靠传输的最高速率。'],
  'channel noise': ['信道噪声', '在传输过程中扰动信号的因素，使接收结果可能偏离发出的信号。'],
  probability: ['概率', '用数值表示事件发生可能性的量。'],
  'random variable': ['随机变量', '将随机试验结果映射到数值的量。'],
  'neural network': ['神经网络', '由多层可学习的变换构成的模型，用于从输入中提取特征或生成预测。'],
  'signal processing': ['信号处理', '对信号进行分析、变换或滤波，以提取有用信息。'],
  regression: ['回归', '根据输入变量预测数值型结果，或估计变量之间关系的方法。'],
  baseline: ['基线；对照基准', '用于衡量新方法改进程度的参考结果或方法。'],
  bandwidth: ['带宽', '信号或信道所占用的频率范围。'],
  experiment: ['实验', '通过控制或记录条件来检验研究问题或假设的过程。'],
  variable: ['变量', '可在研究中测量、控制或发生变化的量。'],
  measurement: ['测量；测量结果', '根据定义的尺度和条件获取被研究量的信息。'],
  significant: ['显著的；重要的', '在统计语境中，常指观测结果通过预设的统计显著性判据。'],
  'confidence interval': ['置信区间', '用样本构造的区间。按同一方法反复采样并构造区间时，覆盖真实参数的比例由置信水平描述。'],
  'statistical significance': ['统计显著性', '指数据在预设的检验标准下提供了反对零假设的证据。'],
  correlation: ['相关性', '描述两个变量共同变化的程度。'],
  dataset: ['数据集', '按研究目的收集或整理的一组数据。'],
  hypothesis: ['假设', '能够依据观测或实验数据检验的陈述。'],
}

const examples = [
  {
    english: 'The mutual information between two variables measures how much observing one variable reduces uncertainty about the other.',
    translation: '两个变量之间的互信息衡量了观测一个变量后，另一个变量的不确定性减少了多少。',
    grammar: '主语是 The mutual information between two variables，谓语是 measures。how much 引导宾语从句，observing one variable 是从句的主语。',
  },
  {
    english: 'This note introduces entropy and mutual information, two quantities that describe how much we can learn from observing a signal.',
    translation: '这份笔记介绍熵和互信息。这两个量描述了我们通过观测信号可以获得多少信息。',
    grammar: 'This note 是主语，introduces 是谓语。two quantities 是同位语，that 引导的定语从句修饰 quantities。',
  },
  {
    english: 'Information theory provides a mathematical language for uncertainty and communication.',
    translation: '信息论为描述不确定性和通信提供了一套数学语言。',
    grammar: 'Information theory 是主语，provides 是谓语，a mathematical language 是宾语。',
  },
  {
    english: 'Entropy measures average uncertainty before an outcome is observed.',
    translation: '熵衡量观测到结果之前的平均不确定性。',
    grammar: 'Entropy 是主语，measures 是谓语。before 引导时间状语从句，其中 is observed 使用被动语态。',
  },
  {
    english: 'It is zero when the variables are independent.',
    translation: '当这些变量相互独立时，互信息为零。',
    grammar: 'It 指代互信息。when 引导时间状语从句，在此表示取零的条件。',
    clue: 'mutual information',
  },
  {
    english: 'An observation is informative when it reduces uncertainty.',
    translation: '一项观测能减少不确定性时，它就提供了信息。',
    grammar: 'An observation 是主语，is informative 是系表结构。when 引导状语从句，说明观测有信息量的条件。',
  },
]

const examplesByTerm: Record<string, string> = {
  'mutual information': '例如，接收信号虽然含有噪声，但若能帮助你猜出发送端发了什么，两个信号之间就有共享的信息。',
  entropy: '例如，公平硬币的两个结果同样可能。相比几乎总是正面的硬币，公平硬币的单次结果更难预测，因此它的熵更大。',
  'information theory': '例如，估算消息能被压缩到多小，需要考虑消息本身的可预测性。这正是信息论讨论的问题之一。',
  'channel capacity': '例如，噪声会限制可靠接收的速度。编码方案可以逼近给定信道的容量，容量的数值取决于噪声、带宽和输入约束等条件。',
}

function normalize(text: string) {
  return text.toLowerCase().replace(/\s+/g, ' ').replace(/^[^\p{L}]+|[^\p{L}\p{N}]+$/gu, '')
}

export function mockInterpret(text: string, explain = false, context = ''): ReadingResult {
  const key = normalize(text)
  const entry = Object.hasOwn(entries, key) ? entries[key] : undefined
  if (entry) {
    const example = explain && Object.hasOwn(examplesByTerm, key) ? examplesByTerm[key] : ''
    return { mode: 'mock', translation: entry[0], detail: [entry[1], example].filter(Boolean).join('\n') }
  }
  const example = examples.find((item) => normalize(item.english) === key && (!item.clue || normalize(context).includes(item.clue)))
  if (example) return {
    mode: 'mock', translation: example.translation, detail: '这段英文已收录在离线示例库中。',
    grammar: explain ? example.grammar : undefined,
  }
  const words = ` ${key.replace(/[^\p{L}\p{N} -]/gu, ' ')} `
  const matches = Object.entries(entries).filter(([word]) => words.includes(` ${word} `))
    .sort(([first], [second]) => second.length - first.length).slice(0, 5)
  return {
    mode: 'mock',
    translation: '',
    detail: matches.length
      ? `完整段落译文需使用 AI。离线词库识别到：\n${matches.map(([word, value]) => `${word} · ${value[0]}`).join('\n')}`
      : '离线词库暂未收录这段内容。可选取更短的术语，或配置后端 AI 服务获取翻译和解释。',
  }
}

export interface ReadingService {
  status(): Promise<ReadingStatus>
  interpret(excerpt: Excerpt, action: 'translate' | 'explain', mode: ReadingMode, signal: AbortSignal, glossary?: AcademicTerm[]): Promise<ReadingResult>
  translatePage(blocks: { id: number; text: string }[], glossary: AcademicTerm[], signal: AbortSignal):
    Promise<{ blocks: { id: number; text: string }[]; provider?: AiProvider }>
  ask(question: string, source: QuestionSource | undefined, signal: AbortSignal, history?: AiTurn[]): Promise<AiAnswer>
  documentKeywords(question: string, signal: AbortSignal, history?: AiTurn[]): Promise<{ terms: string[] }>
  askDocument(question: string, passages: DocumentPassage[], signal: AbortSignal, history?: AiTurn[]): Promise<DocumentAnswer>
  compareDocuments(question: string, documents: ComparisonDocument[], signal: AbortSignal): Promise<{ rows: ComparisonRow[] }>
  interpretImage(image: string, action: ImageAction, signal: AbortSignal): Promise<ImageReadingResult>
  outline(pages: OutlineSource[], signal: AbortSignal): Promise<{ sections: OutlineEntry[] }>
}

export function providerName(provider: AiProvider | undefined) {
  return provider === 'deepseek' ? 'DeepSeek' : provider === 'openai' ? 'OpenAI' : 'AI'
}

async function requestJson<T>(path: string, options: RequestInit, fallback: string): Promise<T> {
  const response = await fetch(path, options).catch(() => { throw new Error(fallback) })
  const data = await response.json().catch(() => undefined)
  if (!response.ok || !data) throw new Error(typeof data?.error === 'string' ? data.error : fallback)
  return data
}

function jsonRequest(method: 'POST' | 'PUT', body: object, signal: AbortSignal): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
}

function requestReading<T>(path: string, body: object, signal: AbortSignal) {
  return requestJson<T>(path, jsonRequest('POST', body, signal), '精读服务暂时不可用，请重试。')
}

function conversationFor(question: string, history: AiTurn[] = []) {
  return {
    question,
    ...(history.length ? { history: history.slice(-3).map(({ question, answer }) => ({
      question: question.slice(0, 450), answer: answer.slice(0, 1050),
    })) } : {}),
  }
}

const settingsError = '无法连接本机 AI 设置。请确认通过 PaperLens 服务地址打开页面，然后重试。'
export const aiSettingsService = {
  get(signal: AbortSignal) {
    return requestJson<AiSettings>('/api/ai-settings', { signal, cache: 'no-store' }, settingsError)
  },
  save(apiKey: string) {
    return requestJson<AiSettings>('/api/ai-settings', jsonRequest('PUT', { apiKey }, AbortSignal.timeout(5000)), settingsError)
  },
  check() {
    return requestJson<{ model: string }>('/api/ai-settings/check',
      jsonRequest('POST', {}, AbortSignal.timeout(12_000)), '暂时无法完成 DeepSeek 连接检查，请重试。')
  },
}

export const readingService: ReadingService = {
  async status() {
    try {
      const response = await fetch('/api/status', { signal: AbortSignal.timeout(5000), cache: 'no-store' })
      if (!response.ok) return { mode: 'mock', backendUnavailable: true }
      const status = await response.json()
      if (status?.mode === 'mock') return { mode: 'mock' }
      if (status?.mode !== 'ai') return { mode: 'mock', backendUnavailable: true }
      return {
        mode: 'ai',
        provider: status.provider === 'deepseek' || status.provider === 'openai' ? status.provider : undefined,
        model: typeof status.model === 'string' ? status.model : undefined,
      }
    } catch {
      return { mode: 'mock', backendUnavailable: true }
    }
  },
  async interpret(excerpt, action, mode, signal, glossary = []) {
    const preferred = glossary.find(({ id }) => id === termKey(excerpt.text))
    if (preferred && (action === 'translate' || mode === 'mock')) {
      return { mode, translation: preferred.chinese, detail: '来自自定义学术术语库。' }
    }
    if (mode === 'mock') return mockInterpret(excerpt.text, action === 'explain', excerpt.context)
    if (excerpt.text.length > 2500) throw new Error('选区超过 2,500 个字符，请分段处理。')
    return requestReading<ReadingResult>('/api/interpret', {
      action, text: excerpt.text, context: excerpt.context.slice(0, 3000),
      glossary: matchedTerms(excerpt.text, glossary),
    }, signal)
  },
  translatePage(blocks, glossary, signal) {
    return requestReading('/api/translate-page', {
      blocks, glossary: matchedTerms(blocks.map(({ text }) => text).join('\n'), glossary),
    }, signal)
  },
  ask(question, source, signal, history) {
    const conversation = conversationFor(question, history)
    if (source && 'image' in source) return requestReading<AiAnswer>('/api/ask-image', { ...conversation, image: source.image }, signal)
    return requestReading<AiAnswer>('/api/ask', {
      ...conversation, text: source?.text.slice(0, 2500) ?? '', context: source?.context.slice(0, 3000) ?? '',
    }, signal)
  },
  documentKeywords(question, signal, history) {
    // Keyword expansion needs only previous questions to resolve pronouns in a follow-up.
    return requestReading('/api/document-keywords', conversationFor(question, history), signal)
  },
  askDocument(question, passages, signal, history) {
    return requestReading('/api/ask-document', { ...conversationFor(question, history), passages }, signal)
  },
  compareDocuments(question, documents, signal) {
    return requestReading('/api/compare-documents', { question, documents }, signal)
  },
  outline(pages, signal) {
    return requestReading<{ sections: OutlineEntry[] }>('/api/outline', { pages }, signal)
  },
  interpretImage(image, action, signal) {
    return requestReading<ImageReadingResult>('/api/interpret-image', { image, action }, signal)
  },
}
