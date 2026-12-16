import { scanPaperText } from './library-text'
import { findInText, type SearchHit } from './pdf'
import type { Note, Paper, Term } from './types'

export type LibraryHit =
  | { kind: 'title'; paper: Paper; snippet: string }
  | { kind: 'text'; paper: Paper; text: SearchHit; snippet: string }
  | { kind: 'note'; paper: Paper; note: Note; snippet: string }
  | { kind: 'term'; paper: Paper; term: Term; snippet: string }

export const libraryResultLimit = 60
const perPaperLimit = 10

function snippetFor(fields: readonly string[], query: string) {
  for (const text of fields) {
    const hit = findInText({ text }, query, 1, 1)[0]
    if (hit) return hit.snippet
  }
}

export function searchLibraryRecords(papers: Paper[], notes: Note[], terms: Term[], query: string) {
  const byId = new Map(papers.map((paper) => [paper.id, paper]))
  const titles: LibraryHit[] = []
  const annotations: LibraryHit[] = []
  const vocabulary: LibraryHit[] = []
  for (const paper of papers) {
    const snippet = snippetFor([paper.name], query)
    if (snippet) titles.push({ kind: 'title', paper, snippet })
    if (titles.length > libraryResultLimit) break
  }
  for (const note of notes) {
    const paper = byId.get(note.paperId)
    if (!paper) continue
    const snippet = snippetFor([note.body, note.quote], query)
    if (snippet) annotations.push({ kind: 'note', paper, note, snippet })
    if (annotations.length > libraryResultLimit) break
  }
  for (const term of terms) {
    const paper = byId.get(term.paperId)
    if (!paper) continue
    const snippet = snippetFor([`${term.english} · ${term.chinese}`, term.context], query)
    if (snippet) vocabulary.push({ kind: 'term', paper, term, snippet })
    if (vocabulary.length > libraryResultLimit) break
  }
  return { titles, annotations, vocabulary }
}

export type LibraryScan = {
  hits: LibraryHit[]
  completed: number
  unreadable: number
  withoutText: number
  limited: boolean
}

export async function searchLibraryText(papers: Paper[], query: string, signal: AbortSignal, onProgress: (scan: LibraryScan) => void) {
  const hits: LibraryHit[] = []
  let completed = 0
  let unreadable = 0
  let withoutText = 0
  let limited = false
  for (const paper of papers) {
    signal.throwIfAborted()
    let hasText = false
    let matches = 0
    try {
      await scanPaperText(paper.id, signal, (page, text) => {
        hasText ||= Boolean(text.trim())
        for (const hit of findInText({ text }, query, page, 1 + Math.min(perPaperLimit - matches, libraryResultLimit - hits.length))) {
          if (matches === perPaperLimit || hits.length === libraryResultLimit) {
            limited = true
            break
          }
          hits.push({ kind: 'text', paper, text: hit, snippet: hit.snippet })
          matches++
        }
      })
      if (!hasText) withoutText++
    } catch {
      signal.throwIfAborted()
      unreadable++
    }
    onProgress({ hits: [...hits], completed: ++completed, unreadable, withoutText, limited })
  }
}
