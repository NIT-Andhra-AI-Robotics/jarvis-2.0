import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isCancel } from 'axios'
import { toFriendlyError } from '@/lib/errors'
import { cancelProcessing, uploadDocument } from './api'
import { knowledgeBaseKey, useKnowledgeBase } from './hooks'
import type { UploadItem } from './types'

const DEFAULT_EXTENSIONS = ['.pdf', '.docx', '.pptx', '.txt']
const DEFAULT_MAX_MB = 50
/** How long finished rows stay in the list before they clear themselves. */
const CLEAR_AFTER_MS = { completed: 4000, cancelled: 2500 } as const

let nextKey = 0

/**
 * The upload queue. Sending the file is tracked here (Axios upload progress, cancel with
 * AbortController); after the server accepts it, the processing status comes from the
 * knowledge base query, so the bar keeps moving until the document is indexed.
 */
export function useUploads(targetFolderId: string | null) {
  const queryClient = useQueryClient()
  const { data: kb, dataUpdatedAt } = useKnowledgeBase()
  const [items, setItems] = useState<UploadItem[]>([])
  const controllers = useRef(new Map<string, AbortController>())

  const patch = useCallback((key: string, changes: Partial<UploadItem>) => {
    setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...changes } : item)))
  }, [])

  const remove = useCallback((key: string) => {
    controllers.current.delete(key)
    setItems((prev) => prev.filter((item) => item.key !== key))
  }, [])

  const extensions = kb?.config.extensions ?? DEFAULT_EXTENSIONS
  const maxMb = kb?.config.max_upload_mb ?? DEFAULT_MAX_MB

  const start = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const key = `upload-${++nextKey}`
        const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`
        const item: UploadItem = { key, name: file.name, ext, size: file.size, status: 'uploading', progress: 0 }

        let problem: string | undefined
        if (!extensions.includes(ext)) problem = 'Unsupported type. Use PDF, DOCX, PPTX or TXT.'
        else if (file.size > maxMb * 1024 * 1024) problem = `Larger than the ${maxMb} MB limit.`
        else if (file.size === 0) problem = 'The file is empty.'

        if (problem) {
          setItems((prev) => [{ ...item, status: 'failed', error: problem }, ...prev])
          continue
        }

        const controller = new AbortController()
        controllers.current.set(key, controller)
        setItems((prev) => [item, ...prev])

        uploadDocument(file, {
          folderId: targetFolderId,
          signal: controller.signal,
          onProgress: (fraction) => patch(key, { progress: fraction }),
        })
          .then((doc) => {
            patch(key, { status: 'processing', progress: 0, documentId: doc.id, acceptedAt: Date.now() })
            return queryClient.invalidateQueries({ queryKey: knowledgeBaseKey })
          })
          .catch((error: unknown) => {
            if (isCancel(error)) patch(key, { status: 'cancelled' })
            else patch(key, { status: 'failed', error: toFriendlyError(error, { 413: `Larger than the ${maxMb} MB limit.` }).message })
          })
          .finally(() => controllers.current.delete(key))
      }
    },
    [extensions, maxMb, patch, queryClient, targetFolderId],
  )

  // Items waiting on the server take their status from the latest document list.
  const uploads = useMemo(
    () =>
      items.map((item): UploadItem => {
        if (item.status !== 'processing' || !item.documentId || !kb) return item
        const doc = kb.documents.find((d) => d.id === item.documentId)
        if (!doc) {
          // Only call it removed once the list was fetched after the server accepted the file.
          return dataUpdatedAt > (item.acceptedAt ?? Infinity) ? { ...item, status: 'cancelled' } : item
        }
        if (doc.status === 'completed') return { ...item, status: 'completed', progress: 1, stage: 'indexed' }
        if (doc.status === 'failed') return { ...item, status: 'failed', error: doc.error ?? 'Processing failed.' }
        return { ...item, progress: doc.progress, stage: doc.stage }
      }),
    [items, kb, dataUpdatedAt],
  )

  // Finished rows clear themselves after a moment; failed rows stay until dismissed.
  const finishedKeys = uploads
    .filter((u) => u.status === 'completed' || u.status === 'cancelled')
    .map((u) => `${u.key}:${u.status}`)
    .join(',')
  useEffect(() => {
    if (!finishedKeys) return
    const timers = finishedKeys.split(',').map((entry) => {
      const [key, status] = entry.split(':') as [string, keyof typeof CLEAR_AFTER_MS]
      return window.setTimeout(() => remove(key), CLEAR_AFTER_MS[status])
    })
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [finishedKeys, remove])

  const cancel = useCallback(
    (key: string) => {
      const item = uploads.find((u) => u.key === key)
      if (!item) return
      if (item.status === 'uploading') {
        controllers.current.get(key)?.abort()
      } else if (item.status === 'processing' && item.documentId) {
        cancelProcessing(item.documentId)
          .then(() => {
            patch(key, { status: 'cancelled' })
            return queryClient.invalidateQueries({ queryKey: knowledgeBaseKey })
          })
          .catch((error: unknown) => patch(key, { status: 'failed', error: toFriendlyError(error).message }))
      } else {
        remove(key)
      }
    },
    [patch, queryClient, remove, uploads],
  )

  return { uploads, start, cancel, extensions, maxMb }
}
