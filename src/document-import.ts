import type { DocumentFormat } from './types'
import { transferExtension } from './document-transfer'
import { presentationTimeoutMs } from '../server/document-limits.mjs'

const contentTypes = {
  pdf: 'application/pdf',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
} as const

export const acceptedDocuments = ['.pdf', '.ppt', '.pptx', transferExtension, ...Object.values(contentTypes)].join(',')

export function documentFormat(file: File): DocumentFormat | undefined {
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  if (extension === 'pdf' || extension === 'ppt' || extension === 'pptx') return extension
  if (file.type === contentTypes.pdf) return 'pdf'
  if (file.type === contentTypes.ppt) return 'ppt'
  if (file.type === contentTypes.pptx) return 'pptx'
}

export class PresentationImportError extends Error {}

export async function convertPresentation(file: File, format: 'ppt' | 'pptx') {
  const response = await fetch('/api/presentation', {
    method: 'POST', headers: { 'Content-Type': contentTypes[format] },
    body: file, signal: AbortSignal.timeout(presentationTimeoutMs + 15_000),
  }).catch(() => {
    throw new PresentationImportError('无法连接本机转换服务，请确认 PaperLens 正在运行。')
  })
  if (!response.ok || !response.headers.get('Content-Type')?.includes(contentTypes.pdf)) {
    const result = await response.json().catch(() => undefined)
    throw new PresentationImportError(typeof result?.error === 'string' ? result.error : 'PPT 转换失败，请重试。')
  }
  return response.blob().catch(() => {
    throw new PresentationImportError('无法读取转换后的页面，请重试。')
  })
}
