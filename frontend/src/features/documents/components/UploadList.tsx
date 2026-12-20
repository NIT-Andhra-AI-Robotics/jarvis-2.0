import { X } from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { STAGE_LABEL, extLabel, formatSize } from '../format'
import type { UploadItem } from '../types'
import { FileTypeIcon } from './FileTypeIcon'

function statusText(item: UploadItem): string {
  const percent = Math.round(item.progress * 100)
  switch (item.status) {
    case 'uploading':
      return `Uploading ${percent}%`
    case 'processing':
      return `Processing · ${STAGE_LABEL[item.stage ?? 'queued']}${item.stage === 'embedding' ? ` ${percent}%` : ''}`
    case 'completed':
      return 'Completed · added to knowledge base'
    case 'cancelled':
      return 'Cancelled'
    case 'failed':
      return item.error ?? 'Failed'
  }
}

const STATUS_TONE: Record<UploadItem['status'], string> = {
  uploading: 'text-arc',
  processing: 'text-amber',
  completed: 'text-[#6fdcaa]',
  cancelled: 'text-muted',
  failed: 'text-danger',
}

const BAR_TONE: Record<UploadItem['status'], string> = {
  uploading: 'bg-arc',
  processing: 'bg-amber',
  completed: 'bg-[#6fdcaa]',
  cancelled: 'bg-muted',
  failed: 'bg-danger',
}

interface UploadListProps {
  uploads: UploadItem[]
  onCancel: (key: string) => void
}

/** One compact row per file: type, name, size, status, a thin progress bar and cancel/dismiss. */
export function UploadList({ uploads, onCancel }: UploadListProps) {
  if (!uploads.length) return null

  return (
    <ul aria-label="Uploads" className="flex max-h-[38vh] flex-col gap-2 overflow-y-auto">
      {uploads.map((item) => {
        const active = item.status === 'uploading' || item.status === 'processing'
        const value = item.status === 'completed' || item.status === 'failed' ? 100 : Math.max(3, item.progress * 100)
        return (
          <li
            key={item.key}
            className={cn(
              'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-[10px] border border-line bg-field px-3 py-2.5 animate-in fade-in-0 slide-in-from-top-1',
              !active && 'opacity-80',
            )}
          >
            <FileTypeIcon ext={item.ext} />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] text-ink" title={item.name}>
                {item.name}
              </p>
              <p className="flex min-w-0 gap-1.5 text-[12px] text-muted">
                <span className="shrink-0">
                  {extLabel(item.ext)} · {formatSize(item.size)} ·
                </span>
                <span className={cn('truncate', STATUS_TONE[item.status])} role={item.status === 'failed' ? 'alert' : undefined}>
                  {statusText(item)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onCancel(item.key)}
              className="grid size-7 place-items-center rounded-md text-muted transition-colors hover:bg-panel hover:text-ink"
              aria-label={active ? `Cancel upload of ${item.name}` : `Dismiss ${item.name}`}
              title={active ? 'Cancel' : 'Dismiss'}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
            {item.status !== 'cancelled' && (
              <Progress
                value={value}
                aria-label={`${item.name}: ${statusText(item)}`}
                className="col-span-3 mt-2"
                indicatorClassName={BAR_TONE[item.status]}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}
