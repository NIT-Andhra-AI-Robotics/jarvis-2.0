import { useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '@/components/ui/Alert'
import { JarvisMark, Wordmark } from '@/components/ui/Logo'
import { FileExplorer } from '@/features/documents/components/FileExplorer'
import { UploadDropzone } from '@/features/documents/components/UploadDropzone'
import { UploadList } from '@/features/documents/components/UploadList'
import { folderPath } from '@/features/documents/format'
import { useKnowledgeBase } from '@/features/documents/hooks'
import { useUploads } from '@/features/documents/useUploads'
import { toFriendlyError } from '@/lib/errors'

/** Upload documents into the knowledge base and organise them in folders. */
export function DocumentsPage() {
  const { data, error, isPending } = useKnowledgeBase()
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null)
  // If the selected folder disappears (deleted elsewhere), uploads fall back to the top level.
  const targetFolderId =
    selectedFolderId && data?.folders.some((f) => f.id === selectedFolderId) ? selectedFolderId : null
  const { uploads, start, cancel, extensions, maxMb } = useUploads(targetFolderId)

  const targetLabel = targetFolderId ? folderPath(data?.folders ?? [], targetFolderId).join(' / ') : 'All documents'

  return (
    <div className="flex min-h-dvh flex-col">
      <title>Documents – Jarvis</title>
      <header className="flex h-14 items-center gap-3 border-b border-line px-5 sm:px-8">
        <JarvisMark size={26} />
        <Wordmark className="text-lg" />
        <span className="text-muted" aria-hidden="true">
          /
        </span>
        <span className="text-[15px] text-ink/90">Documents</span>
        {data && (
          <span className="ml-auto hidden text-[13px] text-muted sm:inline">
            {data.stats.indexed_documents} of {data.stats.total_documents} indexed · {data.stats.total_chunks} passages
          </span>
        )}
        <Link to="/chat" className="ml-auto text-[14px] font-medium text-arc hover:underline sm:ml-4">
          Chat
        </Link>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 content-start gap-6 px-5 py-6 sm:px-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:py-8">
        <h1 className="sr-only">Documents</h1>

        <section aria-labelledby="upload-title" className="flex flex-col gap-3">
          <h2 id="upload-title" className="font-display text-[17px] font-semibold">
            Upload
          </h2>
          <UploadDropzone extensions={extensions} maxMb={maxMb} targetLabel={targetLabel} onFiles={start} />
          <UploadList uploads={uploads} onCancel={cancel} />
        </section>

        <div className="flex min-h-[24rem] flex-col rounded-[14px] border border-line bg-panel p-4 sm:p-5 lg:max-h-[calc(100dvh-8.5rem)]">
          {error ? (
            <Alert>{toFriendlyError(error).message}</Alert>
          ) : isPending ? (
            <p className="py-10 text-center text-[14px] text-muted">Loading documents…</p>
          ) : (
            <FileExplorer
              folders={data.folders}
              documents={data.documents}
              selectedFolderId={targetFolderId}
              onSelectFolder={setSelectedFolderId}
            />
          )}
        </div>
      </main>
    </div>
  )
}
