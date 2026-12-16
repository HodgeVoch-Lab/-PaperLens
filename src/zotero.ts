export type ZoteroPdf = {
  key: string
  title: string
  filename: string
  authors: string
  tags: string[]
  collections: string[]
}

export type ZoteroLibrary = {
  instance: string
  documents: ZoteroPdf[]
  collections: { key: string; name: string; parentCollection: string | false }[]
}

export class ZoteroRequestError extends Error {}

export function zoteroPaperId(instance: string, key: string) {
  return `zotero-${instance}-${key}`
}

export function zoteroItemUrl(key: string) {
  return `zotero://select/library/items/${encodeURIComponent(key)}`
}

async function request(path: string, signal?: AbortSignal) {
  const response = await fetch(`/api/zotero/pdfs${path}`, {
    headers: { 'X-PaperLens-Action': 'zotero-import' },
    signal,
  })
  if (response.ok) return response
  const result = await response.json().catch(() => undefined)
  throw new ZoteroRequestError(result?.error || '无法读取 Zotero，请重试。')
}

export async function readZoteroLibrary(signal: AbortSignal): Promise<ZoteroLibrary> {
  const response = await request('', signal)
  return response.json()
}

export async function readZoteroPdf(instance: string, key: string) {
  const response = await request(`/${encodeURIComponent(key)}?instance=${encodeURIComponent(instance)}`)
  return response.blob()
}
