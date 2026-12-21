import { useId, useState } from 'react'
import { ChevronDown, CircleAlert, CircleCheck, ExternalLink, LoaderCircle, Wrench } from 'lucide-react'
import { cn } from '@/lib/utils'
import { safeHttpUrl, toolLabel } from '../toolCalls'
import type { ToolCall, ToolCallStatus } from '../types'

// Shows the tools Jarvis used for an answer, exactly as the backend reported them.
// It is only rendered when the backend sent tool calls; it never guesses or fills anything in.

const STATUS: Record<ToolCallStatus, { label: string; className: string }> = {
  running: { label: 'Running', className: 'text-amber' },
  completed: { label: 'Completed', className: 'text-arc' },
  failed: { label: 'Failed', className: 'text-danger' },
}

function StatusIcon({ status, className }: { status: ToolCallStatus; className?: string }) {
  const Icon = status === 'running' ? LoaderCircle : status === 'failed' ? CircleAlert : CircleCheck
  return (
    <Icon
      className={cn(
        'size-4 shrink-0',
        STATUS[status].className,
        status === 'running' && 'animate-spin motion-reduce:animate-none',
        className,
      )}
      aria-hidden="true"
    />
  )
}

function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
}

/** Longest input value shown, and how many inputs are listed, so one huge input can't flood the screen. */
const MAX_VALUE = 300
const MAX_INPUTS = 10

function formatValue(value: unknown): string {
  let text: string
  if (typeof value === 'string') text = value
  else if (typeof value === 'number' || typeof value === 'boolean' || value === null) text = String(value)
  else {
    try {
      text = JSON.stringify(value) ?? ''
    } catch {
      text = '(not shown)'
    }
  }
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE)}…` : text
}

function ToolCallItem({ call }: { call: ToolCall }) {
  const label = toolLabel(call.name)
  const inputs = call.arguments ? Object.entries(call.arguments) : null
  // Checked again here, whatever the data came from (server, stream or browser storage).
  const sources = call.sources.flatMap((s) => {
    const url = safeHttpUrl(s.url)
    return url ? [{ url, title: typeof s.title === 'string' && s.title ? s.title : new URL(url).hostname }] : []
  })

  return (
    <li className="px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusIcon status={call.status} />
        <span className="font-medium text-ink">{label}</span>
        {label !== call.name && <span className="text-[12.5px] text-muted">{call.name}</span>}
        <span className={cn('ml-auto text-[12.5px]', STATUS[call.status].className)}>
          {STATUS[call.status].label}
          {call.durationMs !== undefined && <span className="text-muted"> in {formatDuration(call.durationMs)}</span>}
        </span>
      </div>

      {inputs && (
        <div className="mt-2.5">
          <p className="text-[12.5px] text-muted">Input</p>
          {inputs.length === 0 ? (
            <p className="mt-0.5 text-[13px] text-ink/80">None</p>
          ) : (
            <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[13px]">
              {inputs.slice(0, MAX_INPUTS).map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="text-muted">{key}</dt>
                  <dd className="break-words text-ink/90">{formatValue(value)}</dd>
                </div>
              ))}
            </dl>
          )}
          {inputs.length > MAX_INPUTS && (
            <p className="mt-0.5 text-[12.5px] text-muted">and {inputs.length - MAX_INPUTS} more</p>
          )}
        </div>
      )}

      {call.summary && (
        <div className="mt-2.5">
          <p className="text-[12.5px] text-muted">Result</p>
          <p className="mt-0.5 text-[13px] break-words text-ink/90">{call.summary}</p>
        </div>
      )}

      {call.error && (
        <div className="mt-2.5">
          <p className="text-[12.5px] text-muted">Error</p>
          <p className="mt-0.5 text-[13px] break-words text-danger">{call.error}</p>
        </div>
      )}

      {sources.length > 0 && (
        <div className="mt-2.5">
          <p className="text-[12.5px] text-muted">Sources</p>
          <ul className="mt-1 flex flex-col gap-1">
            {sources.map((source, i) => (
              <li key={`${source.url}-${i}`} className="min-w-0">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1.5 text-[13px] text-arc hover:underline"
                >
                  <span className="truncate">{source.title}</span>
                  <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  )
}

interface ToolCallIndicatorProps {
  calls: ToolCall[]
  /** Start expanded (used by the design preview). */
  defaultOpen?: boolean
}

/** A collapsible "Used 2 tools" panel above an answer, like ChatGPT and Gemini. */
export function ToolCallIndicator({ calls, defaultOpen = false }: ToolCallIndicatorProps) {
  const [open, setOpen] = useState(defaultOpen)
  const listId = useId()
  if (calls.length === 0) return null

  const running = calls.filter((c) => c.status === 'running').length
  const failed = calls.filter((c) => c.status === 'failed').length
  const names = [...new Set(calls.map((c) => toolLabel(c.name)))].join(', ')
  const count = `${calls.length} ${calls.length === 1 ? 'tool' : 'tools'}`
  const overall: ToolCallStatus = running ? 'running' : failed ? 'failed' : 'completed'

  return (
    <div className="mb-3 overflow-hidden rounded-[12px] border border-line bg-hull/60">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13.5px] transition-colors hover:bg-panel"
      >
        {overall === 'completed' ? (
          <Wrench className="size-4 shrink-0 text-arc" aria-hidden="true" />
        ) : (
          <StatusIcon status={overall} />
        )}
        <span className="shrink-0 font-medium text-ink">
          {running ? `Using ${count}` : `Used ${count}`}
          {failed > 0 && <span className="text-danger">, {failed} failed</span>}
        </span>
        <span className="min-w-0 truncate text-muted">{names}</span>
        <ChevronDown
          className={cn('ml-auto size-4 shrink-0 text-muted transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ol id={listId} aria-label="Tools used" className="divide-y divide-line border-t border-line">
          {calls.map((call) => (
            <ToolCallItem key={call.key} call={call} />
          ))}
        </ol>
      )}
    </div>
  )
}
