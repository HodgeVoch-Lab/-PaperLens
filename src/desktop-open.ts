import type { Paper } from './types'

type Source = Pick<Paper, 'id' | 'name' | 'tags' | 'zoteroKey'>

export async function readDesktopPdf(token: string) {
  const response = await fetch(`/api/desktop-open/${token}`, { headers: { 'X-PaperLens-Action': 'open-pdf' } })
  const metadata = response.headers.get('X-PaperLens-Document')
  if (!response.ok || !metadata) {
    const result = await response.json().catch(() => undefined)
    throw new Error(result?.error || '无法接收 PDF，请从 Zotero 重新打开。')
  }
  const source: Source = JSON.parse(decodeURIComponent(metadata))
  return { source, response }
}
