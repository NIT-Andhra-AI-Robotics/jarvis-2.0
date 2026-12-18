import { useQuery } from '@tanstack/react-query'
import { Download, ExternalLink } from 'lucide-react'
import { Alert } from '@/components/ui/Alert'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { toFriendlyError } from '@/lib/errors'
import { BROWSER_VIEWABLE, downloadUrl, getDocumentContent, openUrl } from '../api'
import { extLabel, formatDate, formatSize } from '../format'
import type { KbDocument } from '../types'
import { FileTypeIcon } from './FileTypeIcon'

interface DocumentViewerProps {
  doc: KbDocument
  onClose: () => void
}

const linkClass =
  'inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line px-3 text-[13px] text-ink transition-colors hover:border-muted hover:bg-field'

/**
 * Opens a document: shows the text the backend extracted (the same text the RAG pipeline indexed),
 * split by page, slide, section or line block. PDF and TXT can also be opened as the original file.
 */
export function DocumentViewer({ doc, onClose }: DocumentViewerProps) {
  const indexed = doc.status === 'completed'
  const content = useQuery({
    queryKey: ['document-content', doc.id, doc.updated_at],
    queryFn: ({ signal }) => getDocumentContent(doc.id, signal),
    enabled: indexed,
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85dvh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <FileTypeIcon ext={doc.ext} />
            <span className="truncate">{doc.name}</span>
          </DialogTitle>
          <DialogDescription>
            {extLabel(doc.ext)} · {formatSize(doc.size)} · uploaded {formatDate(doc.created_at)}
            {indexed && ` · ${doc.segment_count} ${unitName(doc.unit, doc.segment_count)} · ${doc.chunk_count} passages indexed`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          {BROWSER_VIEWABLE.has(doc.ext) && (
            <a href={openUrl(doc.id)} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <ExternalLink className="size-4 text-muted" aria-hidden="true" /> Open original
            </a>
          )}
          <a href={downloadUrl(doc.id)} download className={linkClass}>
            <Download className="size-4 text-muted" aria-hidden="true" /> Download
          </a>
        </div>

        <div className="-mx-1 min-h-32 flex-1 overflow-y-auto px-1" aria-live="polite">
          {doc.status === 'processing' ? (
            <Alert tone="info">This document is still being processed. Its text appears here once it is indexed.</Alert>
          ) : doc.status === 'failed' ? (
            <Alert>{doc.error ?? 'Processing failed.'} The original file can still be downloaded.</Alert>
          ) : content.isPending ? (
            <p className="py-10 text-center text-[14px] text-muted">Loading text…</p>
          ) : content.isError ? (
            <Alert>{toFriendlyError(content.error, { 404: 'This document no longer exists.' }).message}</Alert>
          ) : content.data.segments.length === 0 ? (
            <Alert tone="info">No text was found in this document.</Alert>
          ) : (
            <ol className="flex flex-col gap-4">
              {content.data.segments.map((segment) => (
                <li key={segment.idx} className="rounded-[10px] border border-line bg-field px-4 py-3">
                  <p className="mb-1.5 text-[12px] font-semibold tracking-wide text-arc uppercase">{segment.location}</p>
                  <p className="text-[14px] leading-relaxed whitespace-pre-wrap text-ink/90">{segment.text}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function unitName(unit: KbDocument['unit'], count: number): string {
  const word = unit === 'lines' ? 'block' : (unit ?? 'part')
  return count === 1 ? word : `${word}s`
}
