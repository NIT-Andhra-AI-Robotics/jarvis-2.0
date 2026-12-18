import type { KbFolder, ProcessingStage } from './types'

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** "3:41 PM" for today, "Dec 7" this year, "Dec 7, 2025" otherwise. */
export function formatDate(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000)
  const now = new Date()
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  }
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
}

export function extLabel(ext: string): string {
  return ext.replace('.', '').toUpperCase()
}

export const STAGE_LABEL: Record<ProcessingStage, string> = {
  queued: 'Queued',
  extracting: 'Reading text',
  chunking: 'Splitting',
  embedding: 'Indexing',
  indexing: 'Saving',
  indexed: 'Indexed',
  failed: 'Failed',
}

/** Folder names from the top level down to `folderId`. */
export function folderPath(folders: KbFolder[], folderId: string | null): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const names: string[] = []
  const seen = new Set<string>()
  let current = folderId
  while (current && !seen.has(current)) {
    seen.add(current)
    const folder = byId.get(current)
    if (!folder) break
    names.unshift(folder.name)
    current = folder.parent_id
  }
  return names
}

/** `folderId` plus every folder inside it, at any depth. */
export function folderAndDescendants(folders: KbFolder[], folderId: string): Set<string> {
  const found = new Set([folderId])
  let grew = true
  while (grew) {
    grew = false
    for (const folder of folders) {
      if (folder.parent_id && found.has(folder.parent_id) && !found.has(folder.id)) {
        found.add(folder.id)
        grew = true
      }
    }
  }
  return found
}
