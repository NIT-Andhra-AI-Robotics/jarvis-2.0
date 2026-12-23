// DEVELOPMENT ONLY — the /dev/tool-indicator page. Not part of production builds (see src/app/router.tsx).
import { FlaskConical } from 'lucide-react'
import { MessageBubble } from '@/features/chat/components/MessageBubble'
import { ToolCallIndicator } from '@/features/chat/components/ToolCallIndicator'
import { PREVIEW_LABEL, SAMPLES } from './toolCallSamples'

function PreviewLabel() {
  return (
    <p className="inline-flex w-fit items-center gap-2 rounded-full border border-amber/50 bg-amber/10 px-3 py-1 text-[13px] font-medium text-amber">
      <FlaskConical className="size-4" aria-hidden="true" />
      {PREVIEW_LABEL}
    </p>
  )
}

/** Shows the tool-call indicator in every state, with sample data, for design review. */
export function ToolIndicatorPreview() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-5 py-8">
      <title>Tool indicator preview – Jarvis (development only)</title>
      <header className="flex flex-col gap-3">
        <PreviewLabel />
        <h1 className="font-display text-2xl font-semibold">Tool-call indicator</h1>
        <p className="text-muted">
          Development only. Everything on this page is sample data written for design review; none of it came from
          the backend or from a real tool run. In the real chat the indicator appears only when the backend reports
          tool calls, which today's backend does not do yet.
        </p>
      </header>

      {SAMPLES.map(({ title, note, message }, i) => (
        <section key={title} aria-labelledby={`sample-${i}`} className="rounded-[14px] border border-line p-4 sm:p-5">
          <PreviewLabel />
          <h2 id={`sample-${i}`} className="mt-3 font-display text-[17px] font-semibold">
            {title}
          </h2>
          <p className="mt-1 text-[14px] text-muted">{note}</p>

          <h3 className="mt-4 text-[13px] text-muted">Collapsed, inside a message</h3>
          <div className="mt-2">
            <MessageBubble message={message} />
          </div>

          <h3 className="mt-5 text-[13px] text-muted">Expanded</h3>
          <div className="mt-2">
            <ToolCallIndicator calls={message.toolCalls} defaultOpen />
          </div>
        </section>
      ))}
    </main>
  )
}
