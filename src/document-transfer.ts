import type { DocumentFormat, Note, Paper } from './types'
import { documentLimitBytes, documentLimitMB } from '../server/document-limits.mjs'

type TransferredNote = Omit<Note, 'id' | 'paperId'>
type TransferMetadata = Pick<Paper, 'name' | 'format' | 'tags'> & { notes: TransferredNote[] }

export const transferExtension = '.paperlens'
const encoder = new TextEncoder()
const signature = encoder.encode('PaperLens/1\n')
const headerSize = signature.length + 4
const metadataLimit = 32 * 1024 * 1024
const formats = new Set<DocumentFormat>(['pdf', 'ppt', 'pptx'])
const noteKinds = new Set<Note['kind']>(['highlight', 'underline', 'comment', 'page-note', 'note', 'translation', 'textbox', 'drawing'])

export class DocumentTransferError extends Error {}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function validPoint(value: unknown): boolean {
  return record(value) && finite(value.x) && finite(value.y) && Math.abs(value.x) < 1000 && Math.abs(value.y) < 1000
}

function validRichText(value: unknown, depth = 0): boolean {
  if (!record(value) || depth > 48 || typeof value.type !== 'string') return false
  return (value.text === undefined || typeof value.text === 'string') &&
    (value.attrs === undefined || record(value.attrs)) &&
    (value.marks === undefined || (Array.isArray(value.marks) && value.marks.every((mark) => record(mark) && typeof mark.type === 'string'))) &&
    (value.content === undefined || (Array.isArray(value.content) && value.content.every((child) => validRichText(child, depth + 1))))
}

function validNote(value: unknown): value is TransferredNote {
  if (!record(value) || !noteKinds.has(value.kind as Note['kind']) ||
      !Number.isSafeInteger(value.page) || (value.page as number) < 1 || !finite(value.createdAt) ||
      typeof value.body !== 'string' || typeof value.quote !== 'string' || !Array.isArray(value.rects)) return false
  if (!value.rects.every((rect) => record(rect) && validPoint(rect) && finite(rect.width) && finite(rect.height) &&
      rect.width >= 0 && rect.width < 1000 && rect.height >= 0 && rect.height < 1000)) return false
  if ((value.kind === 'translation' && !value.rects.length) || (value.kind === 'textbox' && value.rects.length !== 1)) return false
  if (value.kind === 'drawing' && (!record(value.drawing) || !['arrow', 'ellipse', 'rectangle'].includes(value.drawing.kind as string) ||
      !validPoint(value.drawing.from) || !validPoint(value.drawing.to))) return false
  return (value.richText === undefined || validRichText(value.richText)) &&
    (value.savedAnswerIds === undefined || (Array.isArray(value.savedAnswerIds) && value.savedAnswerIds.every((id) => typeof id === 'string')))
}

function validMetadata(value: unknown): value is TransferMetadata {
  return record(value) && typeof value.name === 'string' && Boolean(value.name.trim()) &&
    (value.format === undefined || formats.has(value.format as DocumentFormat)) &&
    Array.isArray(value.tags) && value.tags.every((tag) => typeof tag === 'string') &&
    Array.isArray(value.notes) && value.notes.every(validNote)
}

export async function readDocumentTransfer(file: File) {
  const invalid = () => new DocumentTransferError('文献包格式无效或已经损坏。')
  const header = new Uint8Array(await file.slice(0, headerSize).arrayBuffer())
  if (header.length !== headerSize || !signature.every((byte, index) => byte === header[index])) throw invalid()
  const size = new DataView(header.buffer).getUint32(signature.length)
  const start = headerSize + size
  if (!size || size > metadataLimit || start >= file.size) throw invalid()
  if (file.size - start > documentLimitBytes) throw new DocumentTransferError(`文献包中的 PDF 超过 ${documentLimitMB} MB。`)
  let metadata: unknown
  try {
    metadata = JSON.parse(await file.slice(headerSize, start).text())
  } catch {
    throw invalid()
  }
  if (!validMetadata(metadata)) throw invalid()
  return { metadata, pdf: file.slice(start, file.size, 'application/pdf') }
}

export function documentFilename(name: string, extension: string) {
  return name.replace(/[<>:"/\\|?*]/g, '_').slice(0, 100) + extension
}

export function downloadDocumentFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function downloadDocumentTransfer(paper: Paper, notes: Note[], pdf: Blob) {
  const metadata: TransferMetadata = {
    name: paper.name, format: paper.format, tags: paper.tags,
    notes: notes.map(({ id: _id, paperId: _paperId, ...note }) => note),
  }
  const payload = encoder.encode(JSON.stringify(metadata))
  if (payload.byteLength > metadataLimit || pdf.size > documentLimitBytes) {
    throw new DocumentTransferError('这份文献包超过大小上限，无法导出。')
  }
  const header = new Uint8Array(headerSize)
  header.set(signature)
  new DataView(header.buffer).setUint32(signature.length, payload.byteLength)
  downloadDocumentFile(new Blob([header, payload, pdf], { type: 'application/octet-stream' }),
    documentFilename(paper.name, transferExtension))
}
