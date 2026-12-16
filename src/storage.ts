import { sameNoteAnchor } from './annotations'
import { termKey } from './academic-terms'
import type { AcademicTerm, PageTranslation } from './types'
import { compareLibraryPapers, folderTrail, LibraryChangeError } from './library-folders'
import { appendNoteDraft, appendNoteText, plainDocument } from './note-content'
import type { DocumentLink, DocumentLinkPoint, ExplanationDestination, FolderDetails, LibraryFolder, Note, NoteAnchor, NoteDraft, Paper, PaperDrop, Term, TextMark } from './types'

type Records = {
  papers: Paper
  folders: LibraryFolder
  files: { id: string; bytes?: ArrayBuffer; blob?: Blob }
  notes: Note
  terms: Term
  academicTerms: AcademicTerm
  pageTranslations: PageTranslation
  links: DocumentLink & { pending?: 1 }
}
type Store = keyof Records

const demoFolder: LibraryFolder = { id: 'paperlens-examples', name: '示例文献', parentId: null }

export const demoPaper: Paper = {
  id: 'paperlens-demo',
  name: 'Notes on Information Theory',
  folderId: demoFolder.id,
  tags: ['信息论'],
  page: 1,
  pageCount: 3,
  scale: 1,
  scroll: 0,
  addedAt: 0,
  openedAt: 0,
}

let connection: Promise<IDBDatabase> | undefined

function migrateFolderNames(papers: IDBObjectStore, folders: IDBObjectStore) {
  const known = new Map<string, string>()
  const request = papers.openCursor()
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    const { folder, ...paper } = cursor.value as Omit<Paper, 'folderId'> & { folder?: string }
    const name = typeof folder === 'string' ? folder.trim() : ''
    let folderId = name ? known.get(name) : undefined
    if (name && !folderId) {
      folderId = name === demoFolder.name ? demoFolder.id : newId()
      known.set(name, folderId)
      folders.add({ id: folderId, name, parentId: null } satisfies LibraryFolder)
    }
    cursor.update({ ...paper, folderId: folderId ?? null })
    cursor.continue()
  }
}

function open() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('paperlens', 4)
    request.onupgradeneeded = ({ oldVersion }) => {
      if (!oldVersion) {
        for (const name of ['papers', 'files', 'notes', 'terms'] as const) {
          const store = request.result.createObjectStore(name, { keyPath: 'id' })
          if (name === 'notes' || name === 'terms') store.createIndex('paperId', 'paperId')
        }
      }
      if (oldVersion < 2) {
        const folders = request.result.createObjectStore('folders', { keyPath: 'id' })
        const papers = request.transaction!.objectStore('papers')
        papers.createIndex('folderId', 'folderId')
        if (oldVersion) migrateFolderNames(papers, folders)
        else {
          folders.add(demoFolder)
          papers.add(demoPaper)
        }
      }
      if (oldVersion < 3) {
        const links = request.result.createObjectStore('links', { keyPath: 'id' })
        links.createIndex('pending', 'pending', { unique: true })
        links.createIndex('startPaperId', 'start.paperId')
        links.createIndex('endPaperId', 'end.paperId')
      }
      if (oldVersion < 4) {
        request.result.createObjectStore('academicTerms', { keyPath: 'id' })
        const translations = request.result.createObjectStore('pageTranslations', { keyPath: 'id' })
        translations.createIndex('paperId', 'paperId')
      }
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close()
        connection = undefined
      }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  }).catch((error) => {
    connection = undefined
    throw error
  })
  return connection
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function write(stores: Store[], update: (transaction: IDBTransaction, abort: (error: unknown) => void) => void) {
  const database = await open()
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(stores, 'readwrite')
    transaction.oncomplete = () => resolve()
    let failed: unknown
    transaction.onabort = () => reject(failed ?? transaction.error ?? new Error('保存已取消'))
    function abort(error: unknown) {
      failed = error
      transaction.abort()
    }
    try {
      update(transaction, abort)
    } catch (error) {
      abort(error)
    }
  })
}

export async function list<K extends Store>(store: K): Promise<Records[K][]> {
  return result((await open()).transaction(store).objectStore(store).getAll())
}

export async function listPageTranslations(paperId: string): Promise<PageTranslation[]> {
  const db = await open()
  return result(db.transaction('pageTranslations').objectStore('pageTranslations').index('paperId').getAll(paperId))
}

export function savePageTranslation(translation: PageTranslation) {
  return write(['papers', 'pageTranslations'], (transaction, abort) => {
    const paper = transaction.objectStore('papers').get(translation.paperId)
    paper.onsuccess = () => {
      if (!paper.result) abort(new Error('这份文献已被删除。'))
      else transaction.objectStore('pageTranslations').put(translation)
    }
  })
}

export async function saveAcademicTerm(english: string, chinese: string, previousId?: string) {
  const saved = { id: termKey(english), english: english.trim().replace(/\s+/g, ' '), chinese: chinese.trim() }
  if (!saved.id || !saved.chinese || saved.english.length > 120 || saved.chinese.length > 180) {
    throw new Error('请输入有效的英文术语和首选中文译法。')
  }
  await write(['academicTerms'], (transaction, abort) => {
    const store = transaction.objectStore('academicTerms')
    const existing = store.get(saved.id)
    existing.onsuccess = () => {
      if (existing.result && previousId !== saved.id) {
        abort(new Error('已经有同名术语，请编辑已有条目。'))
        return
      }
      if (previousId && previousId !== saved.id) store.delete(previousId)
      store.put(saved)
    }
  })
  return saved
}

export async function getPaperFile(id: string): Promise<Blob | undefined> {
  const record = await result<Records['files'] | undefined>((await open()).transaction('files').objectStore('files').get(id))
  return record?.blob ?? (record?.bytes ? new Blob([record.bytes], { type: 'application/pdf' }) : undefined)
}

export async function importPaper(paper: Paper, blob: Blob, notes: Note[] = [], reuseExisting = Boolean(paper.zoteroKey)) {
  // Keep the compatible binary record on WebKit, where Blob writes can stall in local profiles.
  const agent = navigator.userAgent
  const useBuffer = agent.includes('AppleWebKit/') && !/(?:Chrome|Chromium)\//.test(agent)
  const file: Records['files'] = useBuffer ? { id: paper.id, bytes: await blob.arrayBuffer() } : { id: paper.id, blob }
  let saved = paper
  const stores: Store[] = ['papers', 'files']
  if (paper.folderId) stores.push('folders')
  if (notes.length) stores.push('notes')
  await write(stores, (transaction) => {
    const papers = transaction.objectStore('papers')
    function add(folderId: string | null) {
      saved = { ...paper, folderId }
      papers.add(saved)
      transaction.objectStore('files').add(file)
      for (const note of notes) transaction.objectStore('notes').add(note)
    }
    function addInFolder() {
      if (!paper.folderId) { add(null); return }
      const folder = transaction.objectStore('folders').get(paper.folderId)
      folder.onsuccess = () => add(folder.result ? paper.folderId : null)
    }
    if (!reuseExisting) { addInFolder(); return }
    // Transactions serialize imports made from multiple tabs and preserve the reader's existing copy.
    const existing = papers.get(paper.id)
    existing.onsuccess = () => {
      if (existing.result) saved = existing.result
      else addInFolder()
    }
  })
  return saved
}

export function updatePaper(id: string, changes: Partial<Omit<Paper, 'id'>>) {
  return write(changes.folderId ? ['papers', 'folders'] : ['papers'], (transaction, abort) => {
    const store = transaction.objectStore('papers')
    const request = store.get(id)
    request.onsuccess = () => {
      if (!request.result) {
        if (changes.name !== undefined) abort(new LibraryChangeError('该文献已被删除。'))
        return
      }
      const updated: Paper = { ...request.result, ...changes }
      if (updated.folderId !== request.result.folderId) delete updated.libraryOrder
      if (!changes.folderId) { store.put(updated); return }
      const folder = transaction.objectStore('folders').get(changes.folderId)
      folder.onsuccess = () => {
        if (folder.result) store.put(updated)
        else abort(new LibraryChangeError('目标文件夹已被删除，请重新选择。'))
      }
    }
  })
}

export async function placeLibraryPaper(id: string, { folderId, sibling }: PaperDrop) {
  const changes = new Map<string, Pick<Paper, 'folderId' | 'libraryOrder'>>()
  await write(folderId ? ['papers', 'folders'] : ['papers'], (transaction, abort) => {
    const store = transaction.objectStore('papers')
    function reorder() {
      const request = store.getAll()
      request.onsuccess = () => {
        const papers = request.result as Paper[]
        const paper = papers.find((item) => item.id === id)
        if (!paper) { abort(new LibraryChangeError('该文献已被删除。')); return }
        const destination = papers.filter((item) => item.folderId === folderId && item.id !== id).sort(compareLibraryPapers)
        const index = sibling ? destination.findIndex((item) => item.id === sibling.id) : destination.length
        if (index < 0) { abort(new LibraryChangeError('目标文献已移动，请重新拖动。')); return }
        destination.splice(index + Number(sibling?.position === 'after'), 0, paper)
        destination.forEach((item, libraryOrder) => {
          if (item.folderId === folderId && item.libraryOrder === libraryOrder) return
          changes.set(item.id, { folderId, libraryOrder })
          store.put({ ...item, folderId, libraryOrder })
        })
      }
    }
    if (folderId === null) { reorder(); return }
    const folder = transaction.objectStore('folders').get(folderId)
    folder.onsuccess = () => {
      if (folder.result) reorder()
      else abort(new LibraryChangeError('目标文件夹已被删除，请重新选择。'))
    }
  })
  return changes
}

export async function saveLibraryFolder(id: string | undefined, details: FolderDetails) {
  const saved: LibraryFolder = { ...details, id: id ?? newId(), name: details.name.trim() }
  if (!saved.name) throw new LibraryChangeError('请输入文件夹名称。')
  await write(['folders'], (transaction, abort) => {
    const store = transaction.objectStore('folders')
    const request = store.getAll()
    request.onsuccess = () => {
      const folders = request.result as LibraryFolder[]
      const byId = new Map(folders.map((folder) => [folder.id, folder]))
      if (id && !byId.has(id)) abort(new LibraryChangeError('该文件夹已被删除。'))
      else if (saved.parentId && !byId.has(saved.parentId)) abort(new LibraryChangeError('目标文件夹已被删除，请重新选择。'))
      else if (folderTrail(byId, saved.parentId).some((folder) => folder.id === saved.id)) {
        abort(new LibraryChangeError('文件夹不能移到自身或它的子文件夹。'))
      } else if (folders.some((folder) => folder.id !== saved.id && folder.parentId === saved.parentId && folder.name === saved.name)) {
        abort(new LibraryChangeError('该位置已有同名文件夹。'))
      } else store.put(saved)
    }
  })
  return saved
}

export async function deleteLibraryFolder(id: string) {
  let parentId: string | null = null
  const movedFolders: LibraryFolder[] = []
  await write(['folders', 'papers'], (transaction, abort) => {
    const store = transaction.objectStore('folders')
    const request = store.getAll()
    request.onsuccess = () => {
      const folders = request.result as LibraryFolder[]
      const removed = folders.find((folder) => folder.id === id)
      if (!removed) { abort(new LibraryChangeError('该文件夹已被删除。')); return }
      parentId = removed.parentId
      const names = new Set(folders.filter((folder) => folder.id !== id && folder.parentId === parentId).map(({ name }) => name))
      for (const child of folders.filter((folder) => folder.parentId === id)) {
        let name = child.name
        for (let suffix = 2; names.has(name); suffix++) {
          const ending = `（${suffix}）`
          name = `${child.name.slice(0, 70 - ending.length)}${ending}`
        }
        names.add(name)
        const moved = { ...child, parentId, name }
        store.put(moved)
        movedFolders.push(moved)
      }
      const papers = transaction.objectStore('papers').index('folderId').openCursor(id)
      papers.onsuccess = () => {
        const cursor = papers.result
        if (!cursor) return
        cursor.update({ ...cursor.value, folderId: parentId, libraryOrder: undefined })
        cursor.continue()
      }
      store.delete(id)
    }
  })
  return { parentId, movedFolders }
}

export function put<K extends 'notes' | 'terms'>(store: K, record: Records[K], replace = true) {
  return write(['papers', store], (transaction) => {
    const paper = transaction.objectStore('papers').get(record.paperId)
    paper.onsuccess = () => {
      if (!paper.result) transaction.abort()
      else if (replace) transaction.objectStore(store).put(record)
      else transaction.objectStore(store).add(record)
    }
  })
}

export function updateNote(id: string, changes: Partial<Pick<Note, 'body' | 'richText' | 'collapsed' | 'previewExpanded' | 'rects' | 'translationEdited'>>) {
  return write(['notes'], (transaction) => {
    const store = transaction.objectStore('notes')
    const request = store.get(id)
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, ...changes })
      else transaction.abort()
    }
  })
}

function pageNoteId(paperId: string, page: number) {
  return JSON.stringify(['page-note', paperId, page])
}

async function writeMarginNote(paperId: string, target: string | NoteAnchor, update: (previous?: Note) => Note) {
  let saved: Note | undefined
  let updateError: unknown
  try {
    await write(['papers', 'notes'], (transaction) => {
      const paper = transaction.objectStore('papers').get(paperId)
      const notes = transaction.objectStore('notes')
      paper.onsuccess = () => {
        if (!paper.result) { transaction.abort(); return }
        const request = typeof target === 'string' ? notes.get(target) : notes.index('paperId').getAll(paperId)
        request.onsuccess = () => {
          try {
            const previous = typeof target === 'string' ? request.result as Note | undefined : (request.result as Note[])
              .filter((note) => note.kind === 'comment' && sameNoteAnchor(note, target))
              .sort((a, b) => b.createdAt - a.createdAt)[0]
            saved = update(previous)
            notes.put(saved)
          } catch (error) {
            updateError = error
            transaction.abort()
          }
        }
      }
    })
  } catch (error) {
    throw updateError ?? error
  }
  return saved!
}

function newPageNote(paperId: string, page: number): Note {
  return { id: pageNoteId(paperId, page), paperId, page, kind: 'page-note', quote: '', rects: [], body: '', createdAt: Date.now() }
}

export function appendExplanation(destination: ExplanationDestination, anchor: NoteAnchor, body: string) {
  const { paperId, page } = anchor
  const target = destination === 'page-note' ? pageNoteId(paperId, page) : anchor
  return writeMarginNote(paperId, target, (previous) => {
    if (previous?.body.includes(body)) return previous
    const note: Note = previous ?? (destination === 'page-note' ? newPageNote(paperId, page) : {
      ...anchor, id: newId(), kind: 'comment', body: '', createdAt: Date.now(),
    })
    return { ...note, ...appendNoteText(note, body) }
  })
}

export function saveAnswerNote(destination: ExplanationDestination, anchor: NoteAnchor, answerId: string, draft: NoteDraft) {
  const { paperId, page } = anchor
  const id = destination === 'page-note' ? pageNoteId(paperId, page) : JSON.stringify(['answer-note', paperId, answerId])
  return writeMarginNote(paperId, id, (previous) => {
    if (previous?.savedAnswerIds?.includes(answerId)) return previous
    const note: Note = previous ?? (destination === 'page-note' ? newPageNote(paperId, page) : {
      ...anchor, id, kind: 'comment', body: '', createdAt: Date.now(),
    })
    return { ...note, ...appendNoteDraft(note, draft), savedAnswerIds: [...(note.savedAnswerIds ?? []), answerId] }
  })
}

function mergeMarginDraft(draft: NoteDraft, base: NoteDraft | undefined, current: Note | undefined): NoteDraft {
  if (base?.body === current?.body && JSON.stringify(base?.richText) === JSON.stringify(current?.richText)) return draft
  // Keep explanation blocks added while the user was editing the original text.
  const prefix = base?.body ? `${base.body}\n\n` : ''
  const baseBlocks = base?.richText?.content ?? (base?.body ? plainDocument(base.body).content : [])
  const currentBlocks = current?.richText?.content
  const formattingUnchanged = currentBlocks ?
    JSON.stringify(baseBlocks) === JSON.stringify(currentBlocks.slice(0, baseBlocks.length)) : !base?.richText
  if (formattingUnchanged && current?.body.startsWith(prefix)) {
    const added = current.body.slice(prefix.length)
    const blocks = currentBlocks?.slice(baseBlocks.length + (base?.body ? 1 : 0))
    if (!blocks && draft.body.includes(added)) return draft
    return appendNoteDraft(draft, { body: added, richText: blocks ? { type: 'doc', content: blocks } : undefined })
  }
  throw new DOMException('笔记已修改。复制当前草稿后请重新打开笔记。', 'NoteEditConflict')
}

export function savePageNoteDraft(paperId: string, page: number, draft: NoteDraft, base: NoteDraft | undefined, expanded: boolean) {
  return writeMarginNote(paperId, pageNoteId(paperId, page), (current) => ({
    ...(current ?? newPageNote(paperId, page)), ...mergeMarginDraft(draft, base, current), collapsed: false, previewExpanded: expanded,
  }))
}

export function saveMarginNoteEdit(base: Note, draft: NoteDraft) {
  return writeMarginNote(base.paperId, base.id, (current) => {
    if (!current) throw new DOMException('这条笔记已删除。', 'NoteEditConflict')
    return { ...current, ...mergeMarginDraft(draft, base, current) }
  })
}

export function remove(store: 'notes' | 'terms' | 'links' | 'academicTerms', id: string) {
  return write([store], (transaction) => transaction.objectStore(store).delete(id))
}

export class LinkChangeError extends Error {}

function withLinkPaper(transaction: IDBTransaction, point: DocumentLinkPoint, missing: () => void, ready: () => void) {
  const request = transaction.objectStore('papers').get(point.paperId)
  request.onsuccess = () => {
    const paper: Paper | undefined = request.result
    if (!paper || !Number.isInteger(point.page) || point.page < 1 || point.page > paper.pageCount) missing()
    else ready()
  }
}

export function startDocumentLink(link: DocumentLink) {
  return write(['papers', 'links'], (transaction, abort) => {
    withLinkPaper(transaction, link.start, () => abort(new LinkChangeError('起点所在的文献或页面已不可用。')), () => {
      const links = transaction.objectStore('links')
      const pending = links.index('pending').getKey(1)
      pending.onsuccess = () => {
        if (pending.result !== undefined) links.delete(pending.result)
        links.add({ ...link, pending: 1 } satisfies Records['links'])
      }
    })
  })
}

export async function finishDocumentLink(id: string, end: DocumentLinkPoint) {
  let saved: DocumentLink | undefined
  await write(['papers', 'links'], (transaction, abort) => {
    withLinkPaper(transaction, end, () => abort(new LinkChangeError('终点所在的文献或页面已不可用。')), () => {
      const links = transaction.objectStore('links')
      const request = links.get(id)
      request.onsuccess = () => {
        const pending: Records['links'] | undefined = request.result
        if (!pending || pending.end) {
          abort(new LinkChangeError('链接起点已变更，请重新建立起点。'))
          return
        }
        saved = { id: pending.id, name: pending.name, start: pending.start, createdAt: pending.createdAt, end }
        links.put(saved)
      }
    })
  })
  return saved!
}

export async function renameDocumentLink(id: string, name: string) {
  let saved: DocumentLink | undefined
  await write(['links'], (transaction, abort) => {
    const links = transaction.objectStore('links')
    const request = links.get(id)
    request.onsuccess = () => {
      if (!request.result) {
        abort(new LinkChangeError('这条链接已删除。'))
        return
      }
      const record: Records['links'] = { ...request.result, name }
      links.put(record)
      saved = record
    }
  })
  return saved!
}

export function changeTextMarks(previous: TextMark[], next?: TextMark) {
  if (!previous.length) return next ? put('notes', next) : Promise.resolve()
  return write(['notes'], (transaction) => {
    const store = transaction.objectStore('notes')
    if (next) {
      const request = store.get(next.id)
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, color: next.color })
        else transaction.abort()
      }
    }
    for (const mark of previous) {
      if (mark.id !== next?.id) store.delete(mark.id)
    }
  })
}

export function deletePaper(id: string) {
  return write(['papers', 'files', 'notes', 'terms', 'links', 'pageTranslations'], (transaction) => {
    transaction.objectStore('papers').delete(id)
    transaction.objectStore('files').delete(id)
    const indexes = [['notes', 'paperId'], ['terms', 'paperId'], ['links', 'startPaperId'], ['links', 'endPaperId'], ['pageTranslations', 'paperId']]
    for (const [store, index] of indexes) {
      const request = transaction.objectStore(store).index(index).openCursor(IDBKeyRange.only(id))
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        cursor.delete()
        cursor.continue()
      }
    }
  })
}

export function newId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, '0')).join('-')
}
