import type { LibraryFolder, Paper } from './types'

export const libraryRootName = '文献库'

export class LibraryChangeError extends Error {}

export function compareLibraryPapers(a: Paper, b: Paper) {
  if (a.libraryOrder !== b.libraryOrder) {
    if (a.libraryOrder === undefined) return 1
    if (b.libraryOrder === undefined) return -1
    return a.libraryOrder - b.libraryOrder
  }
  return b.openedAt - a.openedAt || b.addedAt - a.addedAt || a.id.localeCompare(b.id)
}

export function folderTrail(folders: ReadonlyMap<string, LibraryFolder>, id: string | null | undefined) {
  const trail: LibraryFolder[] = []
  const visited = new Set<string>()
  let folder = id ? folders.get(id) : undefined
  while (folder && !visited.has(folder.id)) {
    trail.push(folder)
    visited.add(folder.id)
    folder = folder.parentId ? folders.get(folder.parentId) : undefined
  }
  return trail.reverse()
}

export function folderOptions(folders: ReadonlyMap<string, LibraryFolder>, excluded?: string) {
  return Array.from(folders.values()).flatMap((folder) => {
    const trail = folderTrail(folders, folder.id)
    if (trail.some(({ id }) => id === excluded)) return []
    return [{ id: folder.id, path: trail.map(({ name }) => name).join(' / ') }]
  }).sort((a, b) => a.path.localeCompare(b.path, 'zh'))
}
