import { JarvisMark } from '@/components/ui/Logo'
import type { ChatMessage } from '../types'
import { MarkdownMessage } from './MarkdownMessage'
import { ToolCallIndicator } from './ToolCallIndicator'

/** One message: the person's on the right as plain text, Jarvis's on the left as Markdown. */
export function MessageBubble({ message }: { message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end" data-role="user">
        <div className="max-w-[85%] rounded-[16px] rounded-br-[5px] border border-line bg-panel px-4 py-2.5 break-words whitespace-pre-wrap">
          <span className="sr-only">You said: </span>
          {message.content}
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-3" data-role="assistant">
      <JarvisMark size={28} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <span className="sr-only">Jarvis said: </span>
        <ToolCallIndicator calls={message.toolCalls} />
        <MarkdownMessage content={message.content} />
      </div>
    </div>
  )
}
