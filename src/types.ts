import type { JSONContent } from '@tiptap/react'

export type Paper = {
  id: string
  name: string
  folderId: string | null
  libraryOrder?: number
  tags: string[]
  page: number
  scale: number
  scroll: number
  pageOffset?: number
  pageCount: number
  addedAt: number
  openedAt: number
  outline?: PaperOutline
  format?: DocumentFormat
  zoteroKey?: string
}

export type LibraryFolder = { id: string; name: string; parentId: string | null }
export type FolderDetails = Pick<LibraryFolder, 'name' | 'parentId'>
export type PaperDetails = Pick<Paper, 'name' | 'folderId' | 'tags'>
export type PaperDrop = { folderId: string | null; sibling?: { id: string; position: 'before' | 'after' } }

export type DocumentFormat = 'pdf' | 'ppt' | 'pptx'
export type OutlineSource = { page: number; excerpts: string[] }
export type OutlineEntry = { page: number; anchor: string; title: string; level: 1 | 2 }
export type OutlineSection = OutlineEntry & { start: number; length: number }
export type PaperOutline = { sections: OutlineSection[]; pagesWithoutText: number }

export type PageRect = { x: number; y: number; width: number; height: number }
export type DrawingKind = 'arrow' | 'rectangle' | 'ellipse'
export type PageDrawing = { kind: DrawingKind; from: Pick<PageRect, 'x' | 'y'>; to: Pick<PageRect, 'x' | 'y'> }
export type ImageRegion = { page: number; rect: PageRect }
export type ImageSelection = ImageRegion & { id: string; paperId: string; image: string }
export type ImageAction = 'translate' | 'explain'

export type Excerpt = {
  paperId: string
  page: number
  text: string
  context: string
  rects: PageRect[]
  start?: number
  end?: number
}

export type DocumentLinkPoint = { paperId: string; page: number; x: number; y: number; quote?: string }
export type DocumentLinkSide = 'start' | 'end'
export type DocumentLink = { id: string; name: string; start: DocumentLinkPoint; end?: DocumentLinkPoint; createdAt: number }
export type LinkTarget = { id: string; side: DocumentLinkSide }
export type PageLinkMarker = { link: DocumentLink; side: DocumentLinkSide; point: DocumentLinkPoint }

export type PageJump = { page: number; text?: { start: number; length: number }; link?: LinkTarget }
export type QuestionSource = Excerpt | ImageSelection
export type PageMenuRequest = {
  page: number; x: number; y: number; excerpt?: Excerpt; marks?: TextMark[]; drawing?: Note; linkPoint?: DocumentLinkPoint
}

export type MarkKind = 'highlight' | 'underline'
export type HighlightColor = 'yellow' | 'orange' | 'pink' | 'purple' | 'blue' | 'cyan' | 'green' | 'gray'

export type NoteDraft = { body: string; richText?: JSONContent }

export type Note = {
  id: string
  paperId: string
  page: number
  kind: MarkKind | 'comment' | 'page-note' | 'note' | 'translation' | 'textbox' | 'drawing'
  quote: string
  rects: PageRect[]
  createdAt: number
  collapsed?: boolean
  previewExpanded?: boolean
  mode?: ReadingMode
  translationEdited?: boolean
  savedAnswerIds?: string[]
  color?: HighlightColor
  anchorKind?: 'image'
  drawing?: PageDrawing
  start?: number
  end?: number
} & NoteDraft

export type NoteAnchor = Pick<Note, 'paperId' | 'page' | 'quote' | 'rects' | 'start' | 'end' | 'anchorKind'>
export type ExplanationDestination = 'page-note' | 'comment'
export type SaveExplanation = (destination: ExplanationDestination, anchor: NoteAnchor, explanation: string) => Promise<boolean>
export type AnswerNote = AiAnswer & { id: string; source: QuestionSource }
export type SaveAnswerNote = (destination: ExplanationDestination, answer: AnswerNote) => Promise<boolean>

export type TextMark = Note & { kind: MarkKind }
export type TextBoxNote = Note & { kind: 'textbox'; rects: [PageRect] }
export type TextBoxTarget = { page: number; rect: PageRect; existing?: TextBoxNote }

export type Term = {
  id: string
  paperId: string
  page: number
  english: string
  chinese: string
  context: string
  createdAt: number
}

export type AcademicTerm = { id: string; english: string; chinese: string }
export type TranslationBlock = { text: string; rect: PageRect; fontHeight: number }
export type PageTranslation = {
  id: string
  paperId: string
  page: number
  blocks: TranslationBlock[]
  provider?: AiProvider
}

export type ReadingMode = 'mock' | 'ai'
export type AiProvider = 'deepseek' | 'openai'
export type ReadingStatus = { mode: ReadingMode; provider?: AiProvider; model?: string; backendUnavailable?: boolean }
export type AiSettings = { status: ReadingStatus; source?: 'settings' | 'environment' }
export type AiAnswer = { answer: string; provider?: AiProvider; imageText?: string }
export type ImageReadingResult = { text: string; translation: string; detail: string }
export type AiTurn = { question: string; answer: string }
export type DocumentPassage = { id: number; page: number; text: string }
export type DocumentClaim = { text: string; citations: { id: number; quote: string }[] }
export type DocumentAnswer = {
  provider?: AiProvider
  insufficientEvidence: boolean
  claims: DocumentClaim[]
}
export type ComparisonDimension = 'method' | 'metrics' | 'conclusion'
export type ComparisonDocument = { id: number; passages: DocumentPassage[] }
export type ComparisonRow = { document: number } & Record<ComparisonDimension, DocumentClaim | null>
export type ReadingResult = {
  mode: ReadingMode
  provider?: AiProvider
  translation: string
  detail: string
  grammar?: string
}
