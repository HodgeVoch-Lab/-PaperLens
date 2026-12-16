import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronRight, CircleAlert, Ellipsis, FileText, Folder, Moon, PanelLeft, PanelLeftClose, PanelLeftOpen, PanelRight, Scan, Settings, Share2, ShieldCheck, Sun, X } from 'lucide-react'
import AiSettingsDialog from './AiSettingsDialog'
import AcademicTermsDialog from './AcademicTermsDialog'
import { saveAcademicTerm } from './storage'
import type { AcademicTerm } from './types'
import AnnotationTextDialog from './AnnotationTextDialog'
import { readDesktopPdf } from './desktop-open'
import { acceptedDocuments, convertPresentation, documentFormat, PresentationImportError } from './document-import'
import { DocumentTransferError, downloadDocumentTransfer, readDocumentTransfer, transferExtension } from './document-transfer'
import EvidenceComparison from './EvidenceComparison'
import Library from './Library'
import { FolderDetailsDialog, PaperDetailsDialog, PaperShareDialog, type ShareFormat } from './LibraryDialogs'
import LibrarySearchDialog from './LibrarySearchDialog'
import LinkManager from './LinkManager'
import type { LibraryHit } from './library-search'
import { folderTrail, libraryRootName, LibraryChangeError } from './library-folders'
import { drawingNames } from './PageDrawings'
import { defaultHighlight, marksForSelection, sameNoteAnchor, textNoteAnchor } from './annotations'
import Inspector, { type Tab } from './Inspector'
import { draftForAnswer, noteImageSource } from './note-content'
import PanelResizer, { type ResizablePanel } from './PanelResizer'
import ParallelReader from './ParallelReader'
import Reader from './Reader'
import { pdfError } from './pdf-hooks'
import type { ReaderAction } from './ReaderContextMenu'
import { readPdfPageCount } from './pdf'
import ZoteroImportDialog from './ZoteroImportDialog'
import { readZoteroPdf, ZoteroRequestError, zoteroPaperId, type ZoteroPdf } from './zotero'
import { readingService, sampleExcerpt } from './reading'
import { appendExplanation, changeTextMarks, deleteLibraryFolder, deletePaper, demoPaper, finishDocumentLink, getPaperFile, importPaper, LinkChangeError, list, newId, placeLibraryPaper, put, remove, renameDocumentLink, saveAnswerNote, saveLibraryFolder, saveMarginNoteEdit, savePageNoteDraft, startDocumentLink, updateNote, updatePaper } from './storage'
import { documentLimitBytes, documentLimitMB } from '../server/document-limits.mjs'
import type { DocumentLink, DocumentLinkPoint, DocumentLinkSide, Excerpt, FolderDetails, HighlightColor, ImageSelection, LibraryFolder, MarkKind, Note, NoteAnchor, NoteDraft, PageDrawing, PageJump, PageLinkMarker, PageRect, Paper, PaperDrop, ReadingResult, ReadingStatus, SaveAnswerNote, SaveExplanation, Term, TextBoxNote, TextBoxTarget, TextMark } from './types'

type Drawer = 'library' | 'inspector'
type Message = { text: string; error?: boolean }
const libraryPreferenceKey = 'paperlens:library-collapsed'
const panelWidthsKey = 'paperlens:panel-widths'
const themeKey = 'paperlens:theme'
const canOpenDesktopCapture = /Windows/i.test(navigator.userAgent) && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
type PanelWidths = Partial<Record<ResizablePanel, number>>

function readPanelWidths(): PanelWidths {
  try {
    const saved = JSON.parse(localStorage.getItem(panelWidthsKey) ?? '{}')
    return {
      library: Number.isFinite(saved?.library) && saved.library > 0 ? saved.library : undefined,
      inspector: Number.isFinite(saved?.inspector) && saved.inspector > 0 ? saved.inspector : undefined,
    }
  } catch {
    return {}
  }
}

export default function App() {
  const [papers, setPapers] = useState<Paper[]>([])
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [libraryFolderId, setLibraryFolderId] = useState<string | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => new Set())
  const [folderEditor, setFolderEditor] = useState<{ id?: string; parentId: string | null }>()
  const [notes, setNotes] = useState<Note[]>([])
  const [terms, setTerms] = useState<Term[]>([])
  const [academicTerms, setAcademicTerms] = useState<AcademicTerm[]>([])
  const [showAcademicTerms, setShowAcademicTerms] = useState(false)
  const [links, setLinks] = useState<DocumentLink[]>([])
  const [showLinkManager, setShowLinkManager] = useState(false)
  const [linkPlacement, setLinkPlacement] = useState<DocumentLinkSide>()
  const cancelLinkPlacement = useCallback(() => setLinkPlacement(undefined), [])
  const linkWrite = useRef(false)
  const [activeId, setActiveId] = useState<string>()
  const [ready, setReady] = useState(false)
  const [storageError, setStorageError] = useState(false)
  const [dark, setDark] = useState(() => {
    try { return localStorage.getItem(themeKey) === 'dark' } catch { return false }
  })
  const [tab, setTab] = useState<Tab>('translate')
  const [drawer, setDrawer] = useState<Drawer>()
  const [panelWidths, setPanelWidths] = useState(readPanelWidths)
  const [resizingPanels, setResizingPanels] = useState(false)
  const [libraryCollapsed, setLibraryCollapsed] = useState(() => {
    try {
      return localStorage.getItem(libraryPreferenceKey) === 'true'
    } catch {
      return false
    }
  })
  const [detailId, setDetailId] = useState<string>()
  const [translationEditor, setTranslationEditor] = useState<Note>()
  const [excerpt, setExcerpt] = useState<Excerpt>()
  const [imageSelection, setImageSelection] = useState<ImageSelection>()
  const [action, setAction] = useState<'translate' | 'explain'>('translate')
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<ReadingStatus>()
  const [showAiSettings, setShowAiSettings] = useState(false)
  const [deferTranslation, setDeferTranslation] = useState(false)
  const [result, setResult] = useState<ReadingResult>()
  const [loading, setLoading] = useState(false)
  const [resultError, setResultError] = useState('')
  const [focusedNote, setFocusedNote] = useState<Note>()
  const [pageJump, setPageJump] = useState<PageJump>()
  const [noteRequest, setNoteRequest] = useState<{ excerpt: Excerpt }>()
  const [message, setMessage] = useState<Message>()
  const [startingCapture, setStartingCapture] = useState(false)
  const [importing, setImporting] = useState<'document' | 'presentation'>()
  const [shareId, setShareId] = useState<string>()
  const [showLibrarySearch, setShowLibrarySearch] = useState(false)
  const [showZoteroImport, setShowZoteroImport] = useState(false)
  const [showEvidenceComparison, setShowEvidenceComparison] = useState(false)
  const [parallel, setParallel] = useState<{ left: string; right?: string }>()
  const [highlightColor, setHighlightColor] = useState<HighlightColor>(defaultHighlight)
  const fileInput = useRef<HTMLInputElement>(null)
  const importDestination = useRef<string | null | undefined>(undefined)
  const importLock = useRef(false)
  const markLock = useRef(false)
  const statusRequest = useRef(0)
  const paper = papers.find((item) => item.id === activeId)
  const currentPaper = useRef(paper)
  currentPaper.current = paper
  const paperNotes = useMemo(() => notes.filter((note) => note.paperId === activeId)
    .sort((a, b) => b.createdAt - a.createdAt), [activeId, notes])
  const pendingLink = links.find((link) => !link.end)
  const paperLinks = useMemo(() => links.flatMap((link): PageLinkMarker[] => {
    const markers: PageLinkMarker[] = []
    if (link.start.paperId === activeId) markers.push({ link, point: link.start, side: 'start' })
    if (link.end && link.end.paperId === activeId) markers.push({ link, point: link.end, side: 'end' })
    return markers
  }), [activeId, links])
  const details = papers.find((item) => item.id === detailId)
  const sharedPaper = papers.find((item) => item.id === shareId)
  const parallelPrimary = papers.find((item) => item.id === parallel?.left)
  const parallelSecondary = papers.find((item) => item.id === parallel?.right)
  const folderIndex = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders])
  const editingFolder = folderEditor?.id ? folderIndex.get(folderEditor.id) : undefined
  const breadcrumb = folderTrail(folderIndex, paper?.folderId).map(({ name }) => name).join(' / ') || libraryRootName
  const isSample = excerpt === sampleExcerpt
  const resultMode = isSample && action === 'translate' ? 'mock' : status?.mode ?? 'mock'
  const firstRect = excerpt?.rects[0]
  const translationId = excerpt && firstRect ? JSON.stringify(['translation', excerpt.paperId, excerpt.page,
    excerpt.start !== undefined && excerpt.end !== undefined ? [excerpt.start, excerpt.end] : [excerpt.text, firstRect.x, firstRect.y]]) : undefined
  const translationAnchor = excerpt && firstRect ? textNoteAnchor(excerpt) : undefined
  const savedTranslation = translationAnchor ? paperNotes.find((note) => note.kind === 'translation' &&
    (note.id === translationId || sameNoteAnchor(note, translationAnchor))) : undefined
  const selectedMarks = useMemo(() => excerpt ? marksForSelection(paperNotes, excerpt) : [], [paperNotes, excerpt])

  const refreshStatus = useCallback(() => {
    const request = ++statusRequest.current
    void readingService.status().then((next) => {
      if (request !== statusRequest.current) return
      setStatus((current) => current && current.mode === next.mode && current.provider === next.provider &&
        current.model === next.model && current.backendUnavailable === next.backendUnavailable ? current : next)
    })
  }, [])

  useEffect(() => {
    refreshStatus()
    window.addEventListener('online', refreshStatus)
    return () => {
      ++statusRequest.current
      window.removeEventListener('online', refreshStatus)
    }
  }, [refreshStatus])

  useLayoutEffect(() => {
    const theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#fcfdff')
    try { localStorage.setItem(themeKey, theme) } catch { /* The current theme still applies. */ }
  }, [dark])

  useEffect(() => {
    if (resizingPanels) return
    try {
      localStorage.setItem(panelWidthsKey, JSON.stringify(panelWidths))
    } catch {
      // The panels can still be resized when preferences cannot be saved.
    }
  }, [panelWidths, resizingPanels])

  useEffect(() => {
    let active = true
    Promise.all([list('papers'), list('notes'), list('terms'), list('folders'), list('links'), list('academicTerms')])
      .then(([library, storedNotes, storedTerms, storedFolders, storedLinks, storedAcademicTerms]) => {
        if (!active) return
        const first = [...library].sort((a, b) => b.openedAt - a.openedAt || b.addedAt - a.addedAt)[0]
        setPapers(library)
        setFolders(storedFolders)
        const byId = new Map(storedFolders.map((folder) => [folder.id, folder]))
        setExpandedFolders(new Set(folderTrail(byId, first?.folderId).map(({ id }) => id)))
        setNotes(storedNotes)
        setTerms(storedTerms)
        setAcademicTerms(storedAcademicTerms)
        setLinks(storedLinks)
        setActiveId(first?.id)
        if (first?.id === demoPaper.id && first.page === 1) setExcerpt(sampleExcerpt)
      }).catch(() => { if (active) setStorageError(true) }).finally(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!excerpt || deferTranslation || (!status && !isSample)) {
      setResult(undefined)
      setResultError('')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setResultError('')
    setResult(undefined)
    const timer = window.setTimeout(() => {
      void readingService.interpret(excerpt, action, resultMode, controller.signal, academicTerms).then((output) => {
        if (!controller.signal.aborted) setResult(output)
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setResultError(error instanceof Error ? error.message : '读取结果失败')
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }, resultMode === 'ai' && action === 'translate' ? 280 : 0)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [excerpt, action, resultMode, isSample, status, deferTranslation, attempt, academicTerms])

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(undefined), message.error ? 7000 : 3000)
    return () => window.clearTimeout(timer)
  }, [message])

  useEffect(() => {
    if (!drawer) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setDrawer(undefined) }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [drawer])

  function failure(error: unknown, fallback: string) {
    const text = error instanceof Error && error.name === 'QuotaExceededError' ? '浏览器本地存储空间不足。' :
      error instanceof Error && error.name === 'NoteEditConflict' ? error.message : fallback
    setMessage({ text, error: true })
  }

  async function openDesktopCapture() {
    if (startingCapture) return
    setStartingCapture(true)
    try {
      const response = await fetch('/api/desktop-capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PaperLens-Action': 'screenshot' },
        body: '{}',
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) {
        const detail = await response.json().catch(() => null)
        throw new Error(detail?.error ?? '请从 Windows 桌面快捷方式重新启动 PaperLens。')
      }
    } catch (error) {
      setMessage({ text: error instanceof Error && error.name === 'Error' ? error.message : '无法启动截图，请重试。', error: true })
    } finally {
      setStartingCapture(false)
    }
  }

  function changePaper(id: string, changes: Partial<Paper>) {
    setPapers((items) => items.map((item) => item.id === id ? { ...item, ...changes } : item))
    void updatePaper(id, changes).catch((error) => failure(error, '阅读进度保存失败，请检查浏览器存储。'))
  }

  function clearSelection() {
    setTranslationEditor(undefined)
    setExcerpt(undefined)
    setImageSelection(undefined)
    setDeferTranslation(false)
    setAction('translate')
    setResult(undefined)
    setResultError('')
    setFocusedNote(undefined)
    setPageJump(undefined)
    setNoteRequest(undefined)
  }

  function selectPaper(target: Paper, page?: number, closeDrawer = true) {
    if (closeDrawer) setDrawer(undefined)
    if (target.id !== activeId || page !== undefined) {
      setLinkPlacement(undefined)
      clearSelection()
      setActiveId(target.id)
      if (page !== undefined) setPageJump({ page })
      changePaper(target.id, { openedAt: Date.now() })
    }
  }

  function openLibraryResult(hit: LibraryHit) {
    setShowLibrarySearch(false)
    if (hit.kind === 'title') {
      selectPaper(hit.paper)
    } else if (hit.kind === 'text') {
      selectPaper(hit.paper, hit.text.page)
      setPageJump({ page: hit.text.page, text: hit.text })
    } else if (hit.kind === 'note') {
      selectPaper(hit.paper, hit.note.page)
      setPageJump(undefined)
      setFocusedNote({ ...hit.note })
    } else {
      selectPaper(hit.paper, hit.term.page)
    }
  }

  async function setLinkPoint(side: DocumentLinkSide, point: DocumentLinkPoint) {
    if (linkWrite.current || point.paperId !== currentPaper.current?.id) return
    linkWrite.current = true
    try {
      if (side === 'start') {
        const names = new Set(links.map(({ name }) => name))
        let number = 1
        while (names.has(`链接 ${number}`)) number++
        const link: DocumentLink = { id: newId(), name: pendingLink?.name ?? `链接 ${number}`, start: point, createdAt: Date.now() }
        await startDocumentLink(link)
        setLinkPlacement(undefined)
        setLinks((items) => [...items.filter(({ end }) => end), link])
        setMessage({ text: `已放置「${link.name}」起点。在参考位置右键建立终点。` })
      } else if (pendingLink) {
        const start = pendingLink.start
        if (start.paperId === point.paperId && start.page === point.page &&
          Math.hypot(start.x - point.x, start.y - point.y) < .004) {
          setMessage({ text: '请在与起点不同的位置放置终点。', error: true })
          return
        }
        const completed = await finishDocumentLink(pendingLink.id, point)
        setLinkPlacement(undefined)
        setLinks((items) => items.map((item) => item.id === completed.id ? completed : item))
        setMessage({ text: `已建立「${completed.name}」。点击圆点即可跳转。` })
      }
    } catch (error) {
      if (error instanceof LinkChangeError) {
        setLinks(await list('links').catch(() => links))
        setMessage({ text: error.message, error: true })
      } else failure(error, '无法保存文献链接，请重试。')
    } finally {
      linkWrite.current = false
    }
  }

  function locateLink(link: DocumentLink, side: DocumentLinkSide) {
    const point = link[side]
    const target = point && papers.find((item) => item.id === point.paperId)
    if (!point || !target) {
      setMessage({ text: '链接对应的文献已不可用。', error: true })
      return
    }
    setShowLinkManager(false)
    window.getSelection()?.removeAllRanges()
    selectPaper(target, point.page)
    setPageJump({ page: point.page, link: { id: link.id, side } })
  }

  function followLink({ link, side }: PageLinkMarker) {
    if (link.end) locateLink(link, side === 'start' ? 'end' : 'start')
    else setShowLinkManager(true)
  }

  function openDocumentCitation(target: PageJump) {
    setDrawer(undefined)
    setFocusedNote(undefined)
    setPageJump(target)
  }

  function revealFolder(id: string | null, index = folderIndex) {
    const trail = folderTrail(index, id)
    setLibraryFolderId(trail.at(-1)?.id ?? null)
    if (trail.length) setExpandedFolders((current) => new Set([...current, ...trail.map((folder) => folder.id)]))
  }

  function toggleLibraryFolder(folder: LibraryFolder) {
    if (!expandedFolders.has(folder.id) || libraryFolderId !== folder.id) { revealFolder(folder.id); return }
    setExpandedFolders((current) => {
      const next = new Set(current)
      next.delete(folder.id)
      return next
    })
    setLibraryFolderId(folder.parentId)
  }

  async function storeFolder(id: string | undefined, changes: FolderDetails) {
    const saved = await saveLibraryFolder(id, changes)
    const next = new Map(folderIndex).set(saved.id, saved)
    setFolders([...next.values()])
    revealFolder(saved.id, next)
  }

  async function removeFolder(folder: LibraryFolder) {
    const { parentId, movedFolders } = await deleteLibraryFolder(folder.id)
    const next = new Map(folderIndex)
    next.delete(folder.id)
    movedFolders.forEach((moved) => next.set(moved.id, moved))
    setFolders([...next.values()])
    setPapers((items) => items.map((item) => item.folderId === folder.id ? { ...item, folderId: parentId, libraryOrder: undefined } : item))
    setExpandedFolders((current) => new Set([...current].filter((id) => id !== folder.id)))
    revealFolder(libraryFolderId === folder.id ? parentId : libraryFolderId, next)
    setMessage({ text: '已删除文件夹' })
  }

  async function dropLibraryPaper(id: string, target: PaperDrop) {
    try {
      const changes = await placeLibraryPaper(id, target)
      setPapers((items) => items.map((item) => {
        const updates = changes.get(item.id)
        return updates ? { ...item, ...updates } : item
      }))
      if (target.folderId !== papers.find((item) => item.id === id)?.folderId) revealFolder(target.folderId)
    } catch (error) {
      failure(error, error instanceof LibraryChangeError ? error.message : '无法移动文献，请重试。')
    }
  }

  function openImport(accept = acceptedDocuments) {
    const input = fileInput.current
    if (!input) return
    importDestination.current = libraryFolderId
    // iPad's file picker can exclude custom file extensions from a MIME-filtered list.
    if (accept) input.accept = accept
    else input.removeAttribute('accept')
    input.click()
  }

  async function exportDocument(target: Paper, format: ShareFormat) {
    let file = await getPaperFile(target.id)
    if (!file && target.id === demoPaper.id) {
      const sample = await fetch(`${import.meta.env.BASE_URL}reading-sample.pdf`)
      if (sample.ok) file = await sample.blob()
    }
    if (!file) throw new DocumentTransferError('找不到这份文献的原始 PDF。')
    const sharedNotes = notes.filter((note) => note.paperId === target.id)
    if (format === 'page') {
      const { downloadDocumentSharePage } = await import('./DocumentSharePage')
      await downloadDocumentSharePage(target, sharedNotes, file)
    } else {
      downloadDocumentTransfer(target, sharedNotes, file)
    }
    setMessage({ text: format === 'page' ? '分享网页已导出，包含原文和笔记。' : '文献包已导出，包含原文和笔记。' })
  }

  async function handleFiles(files: File[], folderId: string | null) {
    if (!ready || storageError || importLock.current || !files.length) return
    importLock.current = true
    setImporting('document')
    let last: Paper | undefined
    let lastWasTransfer = false
    let count = 0
    const errors: string[] = []
    try {
      for (const file of files) {
        const transfer = file.name.toLowerCase().endsWith(transferExtension)
        const format = transfer ? undefined : documentFormat(file)
        if (!format && !transfer) {
          errors.push(`${file.name} · 支持 PDF、PPT、PPTX 和 PaperLens 文献包`)
          continue
        }
        if (!transfer && file.size > documentLimitBytes) {
          errors.push(`${file.name} 超过 ${documentLimitMB} MB`)
          continue
        }
        try {
          const isPresentation = format === 'ppt' || format === 'pptx'
          setImporting(isPresentation ? 'presentation' : 'document')
          const bundle = transfer ? await readDocumentTransfer(file) : undefined
          const pdfFile = bundle?.pdf ?? (isPresentation ? await convertPresentation(file, format) : file)
          const pageCount = await readPdfPageCount(pdfFile)
          const time = Date.now()
          const id = newId()
          const savedNotes: Note[] = bundle?.metadata.notes.map((note) => ({ ...note, id: newId(), paperId: id })) ?? []
          if (savedNotes.some((note) => note.page > pageCount)) throw new DocumentTransferError('文献包中的笔记页码与 PDF 不匹配。')
          const added: Paper = {
            id, name: bundle?.metadata.name ?? (file.name.replace(/\.(?:pdf|pptx?)$/i, '') || '未命名文献'),
            folderId, tags: bundle?.metadata.tags ?? [], format: bundle ? bundle.metadata.format ?? 'pdf' : format,
            addedAt: time, openedAt: time, page: 1, pageCount, scale: 1, scroll: 0,
          }
          const saved = await importPaper(added, pdfFile, savedNotes)
          setPapers((items) => [...items, saved])
          if (savedNotes.length) setNotes((items) => [...items, ...savedNotes])
          last = saved
          lastWasTransfer = transfer
          count += 1
        } catch (error) {
          const reason = error instanceof PresentationImportError || error instanceof DocumentTransferError ? error.message :
            error instanceof Error && error.name === 'QuotaExceededError' ? '浏览器本地存储空间不足' : pdfError(error)
          errors.push(`${file.name} · ${reason}`)
        }
      }
      if (last) {
        setDrawer(undefined)
        clearSelection()
        setActiveId(last.id)
        revealFolder(last.folderId)
        setTab(lastWasTransfer ? 'notes' : 'translate')
      }
      if (errors.length) setMessage({ text: `${count ? `已导入 ${count} 份。\n` : ''}${errors.join('\n')}`, error: true })
      else if (count) setMessage({ text: `已导入 ${count} 份文献` })
    } finally {
      importLock.current = false
      setImporting(undefined)
    }
  }

  async function importZotero(document: ZoteroPdf, instance: string, folderId: string | null) {
    if (!ready || storageError) throw new Error('PaperLens 文献库暂时无法写入。')
    if (importLock.current) throw new Error('已有文献正在导入，请稍后重试。')
    importLock.current = true
    setImporting('document')
    try {
      const pdfFile = await readZoteroPdf(instance, document.key)
      const pageCount = await readPdfPageCount(pdfFile)
      const time = Date.now()
      const saved = await importPaper({
        id: zoteroPaperId(instance, document.key), zoteroKey: document.key,
        name: document.title, tags: document.tags, folderId, format: 'pdf',
        page: 1, pageCount, scale: 1, scroll: 0, addedAt: time, openedAt: time,
      }, pdfFile)
      setPapers((items) => items.some(({ id }) => id === saved.id) ? items : [...items, saved])
    } catch (error) {
      if (error instanceof ZoteroRequestError) throw error
      throw new Error(error instanceof Error && error.name === 'QuotaExceededError' ? '浏览器本地存储空间不足。' : pdfError(error))
    } finally {
      importLock.current = false
      setImporting(undefined)
    }
  }

  const acceptDesktopPdf = useEffectEvent(async (token: string) => {
    importLock.current = true
    setImporting('document')
    try {
      const { source, response } = await readDesktopPdf(token)
      let saved = papers.find(({ id }) => id === source.id)
      if (saved) {
        await response.body?.cancel().catch(() => {})
      } else {
        const pdfFile = await response.blob()
        let pageCount
        try {
          pageCount = await readPdfPageCount(pdfFile)
        } catch (error) {
          throw new Error(pdfError(error))
        }
        const time = Date.now()
        saved = await importPaper({
          ...source, format: 'pdf', folderId: null, page: 1, pageCount, scale: 1,
          scroll: 0, addedAt: time, openedAt: time,
        }, pdfFile, [], true)
        const opened = saved
        setPapers((items) => items.some(({ id }) => id === opened.id) ? items : [...items, opened])
      }
      revealFolder(saved.folderId)
      selectPaper(saved)
    } catch (error) {
      setMessage({
        text: error instanceof Error && error.name === 'QuotaExceededError' ? '浏览器本地存储空间不足。' :
          error instanceof Error ? error.message : '无法打开 PDF，请重试。',
        error: true,
      })
    } finally {
      importLock.current = false
      setImporting(undefined)
    }
  })

  useEffect(() => {
    if (!ready || storageError) return
    function openFromLocation() {
      const token = /^#open-pdf=([a-f0-9]{32})$/.exec(location.hash)?.[1]
      if (!token || importLock.current) return
      history.replaceState(history.state, '', location.pathname + location.search)
      void acceptDesktopPdf(token)
    }
    openFromLocation()
    window.addEventListener('hashchange', openFromLocation)
    return () => window.removeEventListener('hashchange', openFromLocation)
  }, [ready, storageError, importing])

  function selectExcerpt(next: Excerpt) {
    if (excerpt && next.paperId === excerpt.paperId && next.page === excerpt.page && next.text === excerpt.text &&
      next.context === excerpt.context && Math.abs(next.rects[0].y - (excerpt.rects[0]?.y ?? -1)) < .0005 &&
      Math.abs(next.rects[0].x - (excerpt.rects[0]?.x ?? -1)) < .0005) return
    setFocusedNote(undefined)
    setImageSelection(undefined)
    setResult(undefined)
    setLoading(true)
    setExcerpt(next)
    setDeferTranslation(tab === 'ask')
    if (tab !== 'ask') setTab('translate')
    setAction('translate')
  }

  function selectImage(next: ImageSelection) {
    if (next.paperId !== currentPaper.current?.id) return
    setExcerpt(undefined)
    setFocusedNote(undefined)
    setImageSelection(next)
    if (tab !== 'ask') setTab('translate')
    setDrawer('inspector')
  }

  async function applyMark(kind: MarkKind, previous: TextMark[], selected?: Excerpt, color?: HighlightColor) {
    if (markLock.current || !paper) return
    const existing = previous[0]
    if (existing ? existing.paperId !== paper.id : selected?.paperId !== paper.id || !selected.rects.length) return
    const label = kind === 'highlight' ? '高亮' : '下划线'
    let next: TextMark | undefined
    if (existing && color) {
      next = { ...existing, color }
    } else if (!existing && selected) {
      const { page, start, end, text: quote, rects } = selected
      const id = start === undefined || end === undefined ? newId() : JSON.stringify([kind, paper.id, page, start, end])
      next = { id, paperId: paper.id, page, start, end, kind, quote, rects, createdAt: Date.now(), body: '',
        color: kind === 'highlight' ? color ?? highlightColor : undefined }
    }
    markLock.current = true
    const selection = window.getSelection()
    const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined
    try {
      await changeTextMarks(previous, next)
      const replaced = new Set(previous.map((mark) => mark.id))
      if (next) replaced.add(next.id)
      setNotes((items) => {
        const remaining = items.filter((item) => !replaced.has(item.id))
        return next ? [next, ...remaining] : remaining
      })
      setFocusedNote((focused) => focused && replaced.has(focused.id) ? undefined : focused)
      setMessage({ text: existing && next ? '已更改高亮颜色' : next ? `已添加${label}` : `已取消${label}` })
      if (range && selection?.rangeCount && range.startContainer.parentElement?.closest('.textLayer')) {
        const current = selection.getRangeAt(0)
        if (current.startContainer === range.startContainer && current.startOffset === range.startOffset &&
          current.endContainer === range.endContainer && current.endOffset === range.endOffset) selection.removeAllRanges()
      }
      if (paper.id === demoPaper.id) setExcerpt((current) => current === sampleExcerpt ? undefined : current)
    } catch (error) {
      failure(error, `无法更改${label}，请重试。`)
    } finally {
      markLock.current = false
    }
  }

  async function saveNote(draft: NoteDraft, selected?: Excerpt, previous?: Note) {
    if (!paper || (selected && selected.paperId !== paper.id) || (previous && previous.paperId !== paper.id)) return false
    const note: Note = previous ? { ...previous, ...draft } : {
      id: newId(), kind: selected ? 'comment' : 'note',
      ...(selected ? textNoteAnchor(selected) : { paperId: paper.id, page: paper.page, quote: '', rects: [] }),
      createdAt: Date.now(), ...draft,
    }
    try {
      if (previous && (previous.kind === 'page-note' || previous.kind === 'comment')) {
        rememberNote(await saveMarginNoteEdit(previous, draft))
      } else if (previous) {
        await updateNote(previous.id, draft)
        setNotes((items) => items.map((item) => item.id === previous.id ? { ...item, ...draft } : item))
      } else {
        await put('notes', note)
        setNotes((items) => [note, ...items])
      }
      setMessage({ text: note.kind === 'textbox' ? '已保存文本框' : '已保存笔记' })
      if (selected) window.getSelection()?.removeAllRanges()
      if (!previous && note.kind === 'comment' && currentPaper.current?.id === note.paperId) {
        setDrawer(undefined)
        setPageJump(undefined)
        setFocusedNote(note)
      }
      return true
    } catch (error) {
      failure(error, note.kind === 'textbox' ? '无法保存文本框，请重试。' : '无法保存笔记，请重试。')
      return false
    }
  }

  function rememberNote(note: Note) {
    setNotes((items) => [note, ...items.filter((item) => item.id !== note.id)])
  }

  const saveExplanation: SaveExplanation = async (destination, anchor, explanation) => {
    if (!paper || anchor.paperId !== paper.id || anchor.page < 1 || anchor.page > paper.pageCount ||
      !anchor.rects.length || !explanation.trim()) return false
    const heading = anchor.anchorKind === 'image' ? 'AI 图片解释' : 'AI 解释'
    const source = destination === 'page-note' && anchor.quote ? `\n${anchor.quote}` : ''
    try {
      rememberNote(await appendExplanation(destination, anchor, `${heading}${source}\n${explanation.trim()}`))
      setMessage({ text: destination === 'page-note' ? `AI 解释已加入第 ${anchor.page} 页笔记` : 'AI 解释已加入选区的页边笔记' })
      return true
    } catch (error) {
      failure(error, '无法将 AI 解释加入笔记，请重试。')
      return false
    }
  }

  const saveQaAnswer: SaveAnswerNote = async (destination, entry) => {
    const { source, answer, imageText } = entry
    if (!paper || source.paperId !== paper.id || source.page < 1 || source.page > paper.pageCount || !answer.trim()) return false
    if ('image' in source && !noteImageSource(source.image)) return false
    const anchor: NoteAnchor = 'image' in source ? {
      paperId: source.paperId, page: source.page, rects: [source.rect],
      quote: imageText?.trim() || '图片选区', anchorKind: 'image',
    } : textNoteAnchor(source)
    if (!anchor.rects.length) return false
    try {
      rememberNote(await saveAnswerNote(destination, anchor, entry.id, draftForAnswer(entry)))
      setMessage({ text: destination === 'page-note' ? `AI 回答已追加到第 ${anchor.page} 页笔记` : '已在选区旁新建页边笔记' })
      return true
    } catch (error) {
      failure(error, '无法将 AI 回答加入笔记，请重试。')
      return false
    }
  }

  async function saveTextBox(target: TextBoxTarget, draft: NoteDraft) {
    if (!paper || target.page < 1 || target.page > paper.pageCount || !draft.body.trim()) return
    if (target.existing) {
      if (await saveNote(draft, undefined, target.existing)) return target.existing.id
      return
    }
    const note: TextBoxNote = {
      id: newId(), paperId: paper.id, page: target.page, kind: 'textbox', quote: '',
      ...draft, rects: [target.rect], createdAt: Date.now(),
    }
    try {
      await put('notes', note)
      setNotes((items) => [note, ...items])
      setMessage({ text: '已添加文本框' })
      return note.id
    } catch (error) {
      failure(error, '无法保存文本框，请重试。')
    }
  }

  async function moveTextBox(note: TextBoxNote, rect: PageRect) {
    try {
      const rects = [rect]
      await updateNote(note.id, { rects })
      setNotes((items) => items.map((item) => item.id === note.id ? { ...item, rects } : item))
      return true
    } catch (error) {
      failure(error, '无法移动文本框，请重试。')
      return false
    }
  }

  async function saveDrawing(page: number, drawing: PageDrawing) {
    if (!paper || page < 1 || page > paper.pageCount) return false
    const { from, to } = drawing
    const rect = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) }
    const note: Note = { id: newId(), paperId: paper.id, page, kind: 'drawing', body: drawingNames[drawing.kind], quote: '',
      rects: [rect], drawing, createdAt: Date.now() }
    try {
      await put('notes', note)
      rememberNote(note)
      return true
    } catch (error) {
      failure(error, '无法保存图形。')
      return false
    }
  }

  async function removeNote(note: Note) {
    try {
      await remove('notes', note.id)
      setFocusedNote((focused) => focused?.id === note.id ? undefined : focused)
      setNotes((items) => items.filter((item) => item.id !== note.id))
      if (note.kind === 'drawing') setMessage({ text: '已删除图形' })
      return true
    } catch (error) {
      const title = { drawing: '图形', textbox: '文本框', translation: '页内译文' } as const
      const target = note.kind === 'drawing' || note.kind === 'textbox' || note.kind === 'translation' ? title[note.kind] : '笔记'
      failure(error, `无法删除${target}。`)
      return false
    }
  }

  async function savePageNote(pageNumber: number, draft: NoteDraft, base: NoteDraft | undefined, expanded: boolean) {
    if (!paper || pageNumber < 1 || pageNumber > paper.pageCount || !draft.body.trim()) return false
    try {
      const note = await savePageNoteDraft(paper.id, pageNumber, draft, base, expanded)
      rememberNote(note)
      setMessage({ text: `已保存第 ${pageNumber} 页笔记` })
      if (currentPaper.current?.id === note.paperId) {
        setPageJump(undefined)
        setFocusedNote(note)
      }
      return true
    } catch (error) {
      failure(error, '无法保存本页笔记，请重试。')
      return false
    }
  }

  async function saveTranslation() {
    if (!translationAnchor || !translationId || savedTranslation || !result?.translation || loading) return
    const note: Note = {
      ...translationAnchor, id: translationId, kind: 'translation',
      body: result.translation, mode: result.mode, createdAt: Date.now(),
    }
    try {
      await put('notes', note, false)
      rememberNote(note)
      if (currentPaper.current?.id === note.paperId) {
        setPageJump(undefined)
        setFocusedNote(note)
        setDrawer(undefined)
        window.getSelection()?.removeAllRanges()
      }
      setMessage({ text: '已将译文加入页面' })
    } catch (error) {
      failure(error, '无法保存页内译文。')
    }
  }

  async function editTranslation(note: Note, body: string) {
    if (note.kind !== 'translation' || note.paperId !== paper?.id || !body.trim()) return false
    const changes = { body, translationEdited: true }
    try {
      await updateNote(note.id, changes)
      setNotes((items) => items.map((item) => item.id === note.id ? { ...item, ...changes } : item))
      setMessage({ text: '已保存修改后的译文' })
      return true
    } catch (error) {
      failure(error, '无法保存修改后的译文。')
      return false
    }
  }

  async function changeNoteDisplay(note: Note, changes: Partial<Pick<Note, 'collapsed' | 'previewExpanded'>>) {
    try {
      await updateNote(note.id, changes)
      setNotes((items) => items.map((item) => item.id === note.id ? { ...item, ...changes } : item))
      if (changes.collapsed === false && currentPaper.current?.id === note.paperId) {
        setPageJump(undefined)
        setFocusedNote({ ...note, ...changes })
      }
    } catch (error) {
      failure(error, '无法更改笔记的显示状态。')
    }
  }

  async function saveTerm(translation: string) {
    if (!excerpt) return false
    const term: Term = {
      id: JSON.stringify([excerpt.paperId, excerpt.page, excerpt.text.toLowerCase(), excerpt.context]),
      paperId: excerpt.paperId, page: excerpt.page, english: excerpt.text, chinese: translation,
      context: excerpt.context, createdAt: Date.now(),
    }
    try {
      await put('terms', term)
      setTerms((items) => [term, ...items.filter((item) => item.id !== term.id)])
      setMessage({ text: '已加入词汇库' })
      return true
    } catch (error) {
      failure(error, '无法保存词汇，请重试。')
      return false
    }
  }

  function showTab(next: Tab) {
    setTab(next)
    if (next === 'translate') setDeferTranslation(false)
    if (next === 'notes') window.getSelection()?.removeAllRanges()
  }

  function applySelectionAction(action: ReaderAction, selected: Excerpt) {
    selectExcerpt(selected)
    setDrawer('inspector')
    if (action === 'comment') {
      showTab('notes')
      setNoteRequest({ excerpt: selected })
    } else {
      showTab('translate')
    }
  }

  function toggleDesktopLibrary() {
    const collapsed = !libraryCollapsed
    setLibraryCollapsed(collapsed)
    try {
      localStorage.setItem(libraryPreferenceKey, String(collapsed))
    } catch {
      // The current layout remains usable if browser preferences cannot be saved.
    }
  }

  function resizePanel(panel: ResizablePanel, width: number) {
    setPanelWidths((current) => current[panel] === width ? current : { ...current, [panel]: width })
  }

  const panelStyle = {
    '--library-width': panelWidths.library === undefined ? undefined : `${panelWidths.library}px`,
    '--inspector-width': panelWidths.inspector === undefined ? undefined : `${panelWidths.inspector}px`,
  } as CSSProperties
  const libraryToggleLabel = libraryCollapsed ? '展开文献目录' : '收起文献目录'
  const shareCurrentPaper = paper ? () => setShareId(paper.id) : undefined
  return <div className={`app-shell${libraryCollapsed ? ' library-collapsed' : ''}${resizingPanels ? ' resizing-panels' : ''}`} style={panelStyle}>
    <Library papers={papers} folders={folderIndex} expanded={expandedFolders} folderId={libraryFolderId}
      activeId={activeId} importing={importing} isOpen={drawer === 'library'}
      onSelect={selectPaper} onToggleFolder={toggleLibraryFolder} onRoot={() => setLibraryFolderId(null)}
      onPlacePaper={(id, target) => void dropLibraryPaper(id, target)}
      onCreateFolder={() => setFolderEditor({ parentId: libraryFolderId })}
      onManageFolder={(folder) => setFolderEditor({ id: folder.id, parentId: folder.parentId })}
      onManagePaper={(item) => setDetailId(item.id)} onClose={() => setDrawer(undefined)} onImport={() => openImport()}
      onImportTransfer={() => openImport('')}
      onImportZotero={() => setShowZoteroImport(true)}
      onSearch={() => setShowLibrarySearch(true)}
      onCompare={() => setShowEvidenceComparison(true)}
      onManageLinks={() => setShowLinkManager(true)}
      onReadSideBySide={() => { if (paper) setParallel({ left: paper.id }) }}
      onDrop={(files) => void handleFiles(files, libraryFolderId)} onGlossary={() => { setTab('terms'); setDrawer('inspector') }}
      resizer={<PanelResizer panel="library" onResize={resizePanel} onDragChange={setResizingPanels} />} />
    <header className="workspace-header">
      <button type="button" className="icon-button toggle-desktop-library" aria-label={libraryToggleLabel} title={libraryToggleLabel}
        aria-controls="library-panel" aria-expanded={!libraryCollapsed} onClick={toggleDesktopLibrary}>
        {libraryCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
      </button>
      <button className="icon-button toggle-library" aria-label="打开文献目录" aria-controls="library-panel" aria-expanded={drawer === 'library'}
        onClick={() => setDrawer(drawer === 'library' ? undefined : 'library')}><PanelLeft /></button>
      <div className="breadcrumbs">
        <Folder size={17} className="breadcrumb-folder" /><span className="breadcrumb-root" title={breadcrumb}>{breadcrumb}</span>
        {paper && <><ChevronRight size={14} className="breadcrumb-separator" /><FileText size={16} className="breadcrumb-file" /><h1 title={paper.name}>{paper.name}</h1></>}
      </div>
      {paper && <button className="icon-button paper-settings" aria-label="文献设置" title="文献设置" onClick={() => setDetailId(paper.id)}><Ellipsis /></button>}
      <div className="header-end"><span className="local-status"><ShieldCheck size={16} />本地文献库</span>
        <button type="button" className="icon-button theme-toggle" aria-label="深色模式" aria-pressed={dark}
          title={dark ? '切换到浅色模式' : '切换到深色模式'} onClick={() => setDark((value) => !value)}>
          {dark ? <Sun /> : <Moon />}
        </button>
        {canOpenDesktopCapture && <button type="button" className="light-button top-screenshot" aria-label="截图"
          title="区域截图，可钉到桌面" disabled={startingCapture} onClick={() => void openDesktopCapture()}>
          <Scan size={16} /><span>截图</span>
        </button>}
        {shareCurrentPaper && <button type="button" className="light-button top-share-document" aria-label="分享文献"
          aria-haspopup="dialog" title="分享文献" onClick={shareCurrentPaper}>
          <Share2 size={16} /><span>分享文献</span>
        </button>}
        <button type="button" className="light-button top-ai-settings" aria-label="AI 设置" title="AI 设置" onClick={() => setShowAiSettings(true)}>
          <Settings size={16} /><span>AI 设置</span>
        </button>
        <button className="icon-button toggle-inspector" aria-label="打开精读助手" aria-expanded={drawer === 'inspector'}
          onClick={() => setDrawer(drawer === 'inspector' ? undefined : 'inspector')}><PanelRight /></button></div>
    </header>
    {!ready ? <main className="reader reader-loading" role="status">正在打开文献库…</main> :
      storageError ? <main className="reader reader-loading" role="alert">无法访问本地文献库。请检查浏览器是否允许 IndexedDB。</main> :
      <Reader key={activeId ?? 'empty'} paper={paper} status={status} academicTerms={academicTerms} notes={paperNotes}
        links={paperLinks} pendingLink={pendingLink} onSetLinkPoint={(side, point) => void setLinkPoint(side, point)}
        linkPlacement={linkPlacement} onCancelLinkPlacement={cancelLinkPlacement}
        onFollowLink={followLink} onManageLinks={() => setShowLinkManager(true)}
        excerpt={excerpt} imageSelection={imageSelection} sampleSelection={isSample} focusedNote={focusedNote} resizingPanels={resizingPanels} jump={pageJump}
        onChange={(changes) => { if (paper) changePaper(paper.id, changes) }}
        onSelect={selectExcerpt} onSelectImage={selectImage} onSavePageNote={savePageNote}
        onSaveComment={(note, draft) => saveNote(draft, undefined, note)}
        onToggleNote={(note) => void changeNoteDisplay(note, { collapsed: !note.collapsed })}
        onToggleNotePreview={(note) => void changeNoteDisplay(note, { previewExpanded: !note.previewExpanded })}
        onDismissSample={() => setExcerpt((current) => current === sampleExcerpt ? undefined : current)}
        onOpenAiSettings={() => setShowAiSettings(true)}
        onSaveOutline={async (outline) => {
          if (!paper) return
          try {
            await updatePaper(paper.id, { outline })
            setPapers((items) => items.map((item) => item.id === paper.id ? { ...item, outline } : item))
          } catch {
            throw new Error('无法保存文献大纲，请检查浏览器存储空间。')
          }
        }}
        onSelectionAction={applySelectionAction} onMark={applyMark} highlightColor={highlightColor}
        onSaveTextBox={saveTextBox} onMoveTextBox={moveTextBox} onSaveDrawing={saveDrawing} onRemoveNote={removeNote} onEditTranslation={setTranslationEditor}
        onImport={() => openImport()} onOpenTools={() => { showTab('translate'); setDrawer('inspector') }} />}
    <Inspector isOpen={drawer === 'inspector'} paper={paper} papers={papers} tab={tab} excerpt={excerpt} sample={isSample}
      imageSelection={imageSelection} onClearImage={() => setImageSelection(undefined)}
      mode={resultMode} status={status} result={result} showingExplanation={action === 'explain'} loading={loading} error={resultError} noteRequest={noteRequest}
      resizer={<PanelResizer panel="inspector" onResize={resizePanel} onDragChange={setResizingPanels} />}
      notes={paperNotes}
      terms={[...terms].sort((a, b) => b.createdAt - a.createdAt)}
      onClose={() => setDrawer(undefined)} onTab={showTab}
      onShareDocument={shareCurrentPaper}
      onLocateCitation={openDocumentCitation}
      onOpenAiSettings={() => setShowAiSettings(true)} onRefreshStatus={refreshStatus}
      onExplain={() => { setResult(undefined); setLoading(true); setAction('explain'); setAttempt((value) => value + 1) }}
      onRetry={() => setAttempt((value) => value + 1)}
      selectedMarks={selectedMarks} highlightColor={highlightColor}
      onMark={(kind) => void applyMark(kind, selectedMarks.filter((mark) => mark.kind === kind), excerpt)}
      onHighlightColor={(color) => {
        setHighlightColor(color)
        const existing = selectedMarks.filter((mark) => mark.kind === 'highlight')
        if (existing.length) void applyMark('highlight', existing, undefined, color)
      }}
      translationSaved={Boolean(savedTranslation)}
      onSaveTranslation={saveTranslation}
      onEditTranslation={setTranslationEditor}
      onSaveExplanation={saveExplanation}
      onSaveAnswer={saveQaAnswer}
      onSaveNote={saveNote}
      onRemoveNote={(note) => void removeNote(note)}
      onLocateNote={(note) => {
        if (!paper) return
        setDrawer(undefined)
        setPageJump(undefined)
        setFocusedNote({ ...note })
        setExcerpt(undefined)
      }}
      onSaveTerm={saveTerm}
      onOpenAcademicTerms={() => setShowAcademicTerms(true)}
      onRemoveTerm={(term) => void remove('terms', term.id).then(() =>
        setTerms((items) => items.filter((item) => item.id !== term.id))).catch((error) => failure(error, '无法删除词汇。'))}
      onLocateTerm={(term) => {
        const target = papers.find((item) => item.id === term.paperId)
        if (target) selectPaper(target, term.page)
      }} />
    {translationEditor && <AnnotationTextDialog key={translationEditor.id} kind="translation" page={translationEditor.page}
      initial={translationEditor} quote={translationEditor.quote} onSave={({ body }) => editTranslation(translationEditor, body)}
      onDelete={() => removeNote(translationEditor)} onClose={() => setTranslationEditor(undefined)} />}
    {sharedPaper && <PaperShareDialog key={sharedPaper.id} paper={sharedPaper}
      onExport={(format) => exportDocument(sharedPaper, format)} onClose={() => setShareId(undefined)} />}
    {showLibrarySearch && <LibrarySearchDialog papers={papers} notes={notes} terms={terms}
      onOpenResult={openLibraryResult} onClose={() => setShowLibrarySearch(false)} />}
    {showAcademicTerms && <AcademicTermsDialog terms={academicTerms} onClose={() => setShowAcademicTerms(false)}
      onSave={async (english, chinese, previousId) => {
        const saved = await saveAcademicTerm(english, chinese, previousId)
        setAcademicTerms((items) => [...items.filter(({ id }) => id !== previousId && id !== saved.id), saved])
      }}
      onDelete={async (id) => {
        await remove('academicTerms', id)
        setAcademicTerms((items) => items.filter((term) => term.id !== id))
      }} />}
    {showZoteroImport && <ZoteroImportDialog papers={papers} folders={folderIndex} initialFolder={libraryFolderId}
      onImport={importZotero} onClose={() => setShowZoteroImport(false)} onOpen={(item) => {
        setShowZoteroImport(false)
        revealFolder(item.folderId)
        selectPaper(item)
      }} />}
    {showLinkManager && <LinkManager links={links} papers={papers} canPlace={Boolean(paper)} onClose={() => setShowLinkManager(false)}
      onPlace={(side) => {
        setDrawer(undefined)
        setShowLinkManager(false)
        setLinkPlacement(side)
        setMessage({ text: `点按 PDF 页面放置链接${side === 'start' ? '起点' : '终点'}。` })
      }}
      onLocate={locateLink} onRename={async (id, name) => {
        const updated = await renameDocumentLink(id, name)
        setLinks((items) => items.map((item) => item.id === id ? updated : item))
      }} onDelete={async (id) => {
        await remove('links', id)
        setLinks((items) => items.filter((item) => item.id !== id))
        setPageJump((current) => current?.link?.id === id ? undefined : current)
      }} />}
    <EvidenceComparison open={showEvidenceComparison} papers={papers} currentPaper={paper} status={status}
      onClose={() => setShowEvidenceComparison(false)} onOpenSettings={() => setShowAiSettings(true)}
      onLocate={(target, jump) => {
        const stored = papers.find((item) => item.id === target.id)
        if (!stored) return
        selectPaper(stored, jump.page)
        setPageJump(jump)
      }}
      onReadSideBySide={(left, right) => setParallel({ left: left.id, right: right.id })} />
    {parallelPrimary && <ParallelReader papers={papers} primary={parallelPrimary} secondary={parallelSecondary}
      onClose={() => setParallel(undefined)} />}
    <button type="button" className="drawer-shade" data-open={Boolean(drawer)} aria-label="收起侧栏"
      aria-hidden={!drawer} tabIndex={drawer ? 0 : -1} onClick={() => setDrawer(undefined)} />
    <input type="file" ref={fileInput} hidden accept={acceptedDocuments} multiple aria-label="选择文献文件"
      onChange={(event) => {
        const files = Array.from(event.target.files ?? [])
        const folderId = importDestination.current === undefined ? libraryFolderId : importDestination.current
        importDestination.current = undefined
        event.target.value = ''
        void handleFiles(files, folderId)
      }} />
    {message && <div className={`toast${message.error ? ' toast-error' : ''}`} role={message.error ? 'alert' : 'status'}>
      {message.error && <CircleAlert size={17} />}<span>{message.text}</span>
      <button className="icon-button" aria-label="关闭提示" onClick={() => setMessage(undefined)}><X /></button>
    </div>}
    {showAiSettings && <AiSettingsDialog onClose={() => setShowAiSettings(false)} onSaved={(next) => {
      ++statusRequest.current
      setStatus(next)
    }} />}
    {folderEditor && (folderEditor.id === undefined || editingFolder) && <FolderDetailsDialog folder={editingFolder}
      folders={folderIndex} initialParent={folderEditor.parentId} onClose={() => setFolderEditor(undefined)}
      onSave={(changes) => storeFolder(folderEditor.id, changes)} onDelete={editingFolder ? () => removeFolder(editingFolder) : undefined} />}
    {details && <PaperDetailsDialog key={details.id} paper={details} folders={folderIndex} onClose={() => setDetailId(undefined)}
      onSave={async (changes) => {
        await updatePaper(details.id, changes)
        setPapers((items) => items.map((item) => item.id === details.id ?
          { ...item, ...changes, libraryOrder: item.folderId === changes.folderId ? item.libraryOrder : undefined } : item))
        if (changes.folderId !== details.folderId) revealFolder(changes.folderId)
      }}
      onDelete={async () => {
        await deletePaper(details.id)
        setPapers((items) => items.filter((item) => item.id !== details.id))
        setNotes((items) => items.filter((item) => item.paperId !== details.id))
        setTerms((items) => items.filter((item) => item.paperId !== details.id))
        setLinks((items) => items.filter(({ start, end }) => start.paperId !== details.id && end?.paperId !== details.id))
        if (currentPaper.current?.id === details.id) {
          setLinkPlacement(undefined)
          const next = papers.filter((item) => item.id !== details.id).sort((a, b) => b.openedAt - a.openedAt)[0]
          clearSelection()
          setActiveId(next?.id)
        }
        setMessage({ text: '已删除文献' })
      }} />}
  </div>
}
