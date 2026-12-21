import { CircleAlert, CircleStop, RotateCcw, SquarePen } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Failure } from '../types'

interface FailureNoticeProps {
  failure: Failure
  onRetry: () => void
  /** For a conversation the server no longer has: start a new chat with the unanswered message. */
  onStartNew: () => void
}

/** Explains why the last message has no answer, with the one action that helps. */
export function FailureNotice({ failure, onRetry, onStartNew }: FailureNoticeProps) {
  const stopped = failure.kind === 'stopped'
  const lost = failure.kind === 'lost'
  const Icon = stopped ? CircleStop : CircleAlert

  return (
    <div
      role={stopped ? 'status' : 'alert'}
      data-testid="failure-notice"
      data-kind={failure.kind}
      className={cn(
        'flex gap-2.5 rounded-[12px] border px-3.5 py-3 text-[14px] leading-snug',
        stopped ? 'border-line bg-panel' : 'border-danger/40 bg-danger/10',
      )}
    >
      <Icon className={cn('mt-px size-4 shrink-0', stopped ? 'text-muted' : 'text-danger')} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p>{failure.message}</p>
        <button
          type="button"
          onClick={lost ? onStartNew : onRetry}
          className="mt-2.5 inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line px-3 text-[13.5px] font-medium transition-colors hover:border-muted hover:bg-panel"
        >
          {lost ? (
            <>
              <SquarePen className="size-4" aria-hidden="true" /> Start a new chat with this message
            </>
          ) : (
            <>
              <RotateCcw className="size-4" aria-hidden="true" /> Retry
            </>
          )}
        </button>
      </div>
    </div>
  )
}
