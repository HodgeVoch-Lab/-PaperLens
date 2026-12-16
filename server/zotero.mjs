import { basename, dirname, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LocalPdfError, streamLocalPdf } from './local-pdf.mjs'

const libraryUrl = 'http://127.0.0.1:23119/api/users/0/'
const itemKey = /^[A-Z2-9]{8}$/
const serverId = /^[A-Za-z0-9_-]{1,80}$/

class ZoteroError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function zoteroGet(fetcher, path, instance, signal = AbortSignal.timeout(12_000)) {
  const headers = { 'Zotero-API-Version': '3' }
  if (instance && instance !== 'local') headers['Zotero-Server-ID'] = instance
  let response
  try {
    response = await fetcher(new URL(path, libraryUrl), {
      headers, redirect: 'error', signal,
    })
  } catch {
    throw new ZoteroError(503, '无法连接 Zotero。请打开同一台电脑上的 Zotero 桌面版后重试。')
  }
  if (response.ok) return response
  await response.body?.cancel().catch(() => {})
  if (response.status === 403) {
    throw new ZoteroError(403, '请在 Zotero 的「设置 → 高级」中勾选「允许此计算机上的其他应用程序与 Zotero 通信」，然后重试。')
  }
  if (response.status === 412) throw new ZoteroError(409, 'Zotero 文献库已切换。请刷新列表后重试。')
  if (response.status === 404) throw new ZoteroError(404, 'Zotero 中找不到这个附件，请刷新列表。')
  throw new ZoteroError(502, 'Zotero 无法读取文献库。请检查 Zotero 是否已更新并重试。')
}

function pdfAttachment(data) {
  return data?.itemType === 'attachment' && itemKey.test(data.key ?? '') && !data.deleted &&
    ['imported_file', 'imported_url', 'linked_file'].includes(data.linkMode) &&
    data.contentType?.toLowerCase() === 'application/pdf'
}

function tags(data) {
  return (data?.tags ?? []).map(({ tag }) => tag?.trim()).filter(Boolean)
}

function instanceId(response) {
  const id = response.headers.get('Zotero-Server-ID')
  return id && serverId.test(id) ? id : 'local'
}

function titleAndTags(attachment, parent, filename) {
  return {
    title: parent?.title?.trim() || filename.replace(/\.pdf$/i, '') || '未命名文献',
    tags: [...new Set([...tags(parent), ...tags(attachment)])],
  }
}

async function listPdfs(fetcher) {
  const response = await zoteroGet(fetcher, 'items?itemType=attachment&sort=dateModified')
  const instance = instanceId(response)
  const attachments = (await response.json()).map(({ data }) => data).filter(pdfAttachment)
  const parentKeys = [...new Set(attachments.map(({ parentItem }) => parentItem).filter((key) => itemKey.test(key ?? '')))]
  const parents = new Map()
  for (let offset = 0; offset < parentKeys.length; offset += 50) {
    const keys = parentKeys.slice(offset, offset + 50)
    const result = await zoteroGet(fetcher, `items?itemKey=${keys.join(',')}`, instance)
    for (const { data } of await result.json()) parents.set(data.key, data)
  }
  const collectionResponse = await zoteroGet(fetcher, 'collections', instance)
  const collections = (await collectionResponse.json()).map(({ data }) => data)
  const collectionNames = new Map(collections.map(({ key, name }) => [key, name]))
  const documents = attachments.map((attachment) => {
    const parent = parents.get(attachment.parentItem)
    const filename = attachment.filename || attachment.title || '附件.pdf'
    const authors = (parent?.creators ?? []).map((creator) =>
      creator.name || [creator.firstName, creator.lastName].filter(Boolean).join(' ')).filter(Boolean).join(', ')
    return {
      key: attachment.key, filename, authors, ...titleAndTags(attachment, parent, filename),
      collections: [...new Set([...(parent?.collections ?? []), ...(attachment.collections ?? [])])]
        .filter((key) => collectionNames.has(key)),
    }
  })
  return { instance, documents, collections: collections.map(({ key, name, parentCollection }) => ({ key, name, parentCollection })) }
}

async function attachmentPath(fetcher, key, instance, signal) {
  const location = await zoteroGet(fetcher, `items/${key}/file/view/url`, instance, signal)
  try {
    const url = new URL((await location.text()).trim())
    if (url.hostname) throw new Error()
    return fileURLToPath(url)
  } catch {
    throw new ZoteroError(404, '本机找不到 PDF。请先在 Zotero 中打开或下载这个附件，再重试。')
  }
}

async function sendPdf(fetcher, response, key, instance) {
  const item = await zoteroGet(fetcher, `items/${key}`, instance)
  const { data } = await item.json()
  if (!pdfAttachment(data) || data.key !== key) throw new ZoteroError(422, '该 Zotero 条目没有可导入的 PDF 附件。')
  await streamLocalPdf(await attachmentPath(fetcher, key, instance), response)
}

export function normalizedPdfPath(path) {
  const value = normalize(path)
  return process.platform === 'win32' ? value.toLowerCase() : value
}

export async function findZoteroPdf(fetcher, path) {
  const signal = AbortSignal.timeout(2000)
  const folder = dirname(path)
  const candidate = basename(folder)
  const stored = /^storage$/i.test(basename(dirname(folder))) && itemKey.test(candidate)
  const request = await zoteroGet(fetcher, stored ? `items/${candidate}` : 'items?itemType=attachment', undefined, signal)
  const instance = instanceId(request)
  const result = await request.json()
  const names = stored ? [result.data] : result.map(({ data }) => data).filter((data) =>
    data.linkMode === 'linked_file' && data.path &&
    (normalizedPdfPath(data.path) === normalizedPdfPath(path) ||
      (data.path.startsWith('attachments:') && normalizedPdfPath(basename(data.path.slice(12))) === normalizedPdfPath(basename(path)))))
  for (const attachment of names.filter(pdfAttachment)) {
    const file = await attachmentPath(fetcher, attachment.key, instance, signal).catch(() => undefined)
    if (!file || normalizedPdfPath(file) !== normalizedPdfPath(path)) continue
    let parent
    if (itemKey.test(attachment.parentItem ?? '')) {
      parent = await zoteroGet(fetcher, `items/${attachment.parentItem}`, instance, signal)
        .then((response) => response.json()).then(({ data }) => data).catch(() => undefined)
    }
    return { instance, key: attachment.key, ...titleAndTags(attachment, parent, basename(path)) }
  }
}

export function createZoteroHandler({ fetcher, send }) {
  return async (request, response, path) => {
    try {
      if (path === '/api/zotero/pdfs') {
        send(response, 200, await listPdfs(fetcher))
        return
      }
      const key = /^\/api\/zotero\/pdfs\/([A-Z2-9]{8})$/.exec(path)?.[1]
      const instance = new URL(request.url, 'http://localhost').searchParams.get('instance')
      if (!key || !serverId.test(instance ?? '')) {
        send(response, 400, { error: 'Zotero 附件标识无效。请刷新列表后重试。' })
        return
      }
      await sendPdf(fetcher, response, key, instance)
    } catch (error) {
      if (response.headersSent || response.destroyed) {
        response.destroy()
        return
      }
      const known = error instanceof ZoteroError || error instanceof LocalPdfError
      send(response, known ? error.status : 502, {
        error: known ? error.message : '无法读取 Zotero 数据，请从文献列表重试。',
      })
    }
  }
}
