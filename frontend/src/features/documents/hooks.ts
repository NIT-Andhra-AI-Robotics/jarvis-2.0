import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  cancelProcessing,
  createFolder,
  deleteDocument,
  deleteFolder,
  getKnowledgeBase,
  updateDocument,
  updateFolder,
} from './api'

export const knowledgeBaseKey = ['knowledge-base'] as const

/**
 * Folders, documents and their processing status. While any document is being processed
 * it re-checks every second, so progress and status stay live; otherwise it stays quiet.
 */
export function useKnowledgeBase() {
  return useQuery({
    queryKey: knowledgeBaseKey,
    queryFn: getKnowledgeBase,
    refetchInterval: (query) =>
      query.state.data?.documents.some((d) => d.status === 'processing') ? 1000 : false,
  })
}

/** Wraps a change so the document list refreshes afterwards, whether it worked or not. */
function useKbMutation<TVariables, TResult>(mutationFn: (variables: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: knowledgeBaseKey }),
  })
}

export const useRenameDocument = () =>
  useKbMutation(({ id, name }: { id: string; name: string }) => updateDocument(id, { name }))

export const useMoveDocument = () =>
  useKbMutation(({ id, folderId }: { id: string; folderId: string | null }) => updateDocument(id, { folder_id: folderId }))

export const useDeleteDocument = () => useKbMutation((id: string) => deleteDocument(id))

export const useCancelProcessing = () => useKbMutation((id: string) => cancelProcessing(id))

export const useCreateFolder = () =>
  useKbMutation(({ name, parentId }: { name: string; parentId: string | null }) =>
    createFolder({ name, parent_id: parentId }),
  )

export const useRenameFolder = () =>
  useKbMutation(({ id, name }: { id: string; name: string }) => updateFolder(id, { name }))

export const useMoveFolder = () =>
  useKbMutation(({ id, parentId }: { id: string; parentId: string | null }) => updateFolder(id, { parent_id: parentId }))

export const useDeleteFolder = () => useKbMutation((id: string) => deleteFolder(id))
