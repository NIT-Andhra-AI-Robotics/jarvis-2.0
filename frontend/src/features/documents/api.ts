import { env } from '@/lib/env'
import { http } from '@/lib/http'
import type { DocumentContent, KbDocument, KbFolder, KnowledgeBase } from './types'

// Requests to the knowledge base API served by the Jarvis MCP server (mcp/rag/api.py).
// In development Vite forwards these paths to VITE_DEV_DOCS_API_TARGET (see vite.config.ts).

/** Every change must carry this header; the server rejects writes without it (cross-site request protection). */
const WRITE = { headers: { 'X-Jarvis-Request': '1' } }

export async function getKnowledgeBase(): Promise<KnowledgeBase> {
  const { data } = await http.get<KnowledgeBase>('/kb')
  return data
}

interface UploadOptions {
  folderId: string | null
  signal: AbortSignal
  /** Called with 0–1 as the file is sent. */
  onProgress: (fraction: number) => void
}

export async function uploadDocument(file: File, { folderId, signal, onProgress }: UploadOptions): Promise<KbDocument> {
  const form = new FormData()
  form.append('file', file)
  if (folderId) form.append('folder_id', folderId)
  const { data } = await http.post<KbDocument>('/documents', form, {
    // The shared client defaults to JSON, and Axios would then turn the FormData into JSON.
    // Naming multipart here keeps it a real file upload; the browser adds the boundary itself.
    headers: { ...WRITE.headers, 'Content-Type': 'multipart/form-data' },
    signal,
    // Large files on slow connections can take minutes; the 15 s default is for normal requests.
    timeout: 0,
    onUploadProgress: (event) => {
      if (event.total) onProgress(event.loaded / event.total)
    },
  })
  return data
}

export async function cancelProcessing(id: string): Promise<void> {
  await http.post(`/documents/${id}/cancel`, undefined, WRITE)
}

export async function updateDocument(id: string, changes: { name?: string; folder_id?: string | null }): Promise<KbDocument> {
  const { data } = await http.patch<KbDocument>(`/documents/${id}`, changes, WRITE)
  return data
}

export async function deleteDocument(id: string): Promise<void> {
  await http.delete(`/documents/${id}`, WRITE)
}

export async function createFolder(body: { name: string; parent_id: string | null }): Promise<KbFolder> {
  const { data } = await http.post<KbFolder>('/folders', body, WRITE)
  return data
}

export async function updateFolder(id: string, changes: { name?: string; parent_id?: string | null }): Promise<KbFolder> {
  const { data } = await http.patch<KbFolder>(`/folders/${id}`, changes, WRITE)
  return data
}

/** Deleting a folder moves its documents and subfolders up one level; nothing inside is deleted. */
export async function deleteFolder(id: string): Promise<void> {
  await http.delete(`/folders/${id}`, WRITE)
}

/** Text the backend extracted from a document, one entry per page, slide, section or line block. */
export async function getDocumentContent(id: string, signal?: AbortSignal): Promise<DocumentContent> {
  const { data } = await http.get<DocumentContent>(`/documents/${id}/content`, { signal })
  return data
}

/** Link that downloads the original uploaded file. */
export function downloadUrl(id: string): string {
  return `${env.apiBaseUrl}/documents/${id}/file?download=1`
}

/** Types the backend serves inline, so the browser can show the original file itself. */
export const BROWSER_VIEWABLE = new Set(['.pdf', '.txt'])

/** Link that opens the original file in the browser (PDF and TXT only; others download). */
export function openUrl(id: string): string {
  return `${env.apiBaseUrl}/documents/${id}/file`
}
