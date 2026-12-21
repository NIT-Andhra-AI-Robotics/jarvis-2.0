import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import { JarvisMark } from '@/components/ui/Logo'
import { useStreamDrafts } from '../store'
import type { Conversation } from '../types'
import { FailureNotice } from './FailureNotice'
import { MarkdownMessage } from './MarkdownMessage'
import { MessageBubble } from './MessageBubble'
import { ToolCallIndicator } from './ToolCallIndicator'
import { WorkingIndicator } from './WorkingIndicator'

/** How close to the bottom (in pixels) still counts as "reading the latest". */
const NEAR_BOTTOM = 96

interface MessageListProps {
  conversation: Conversation
  onRetry: () => void
  onStartNew: () => void
}

/**
 * The conversation, scrolled to the newest message. If the person has scrolled up to read,
 * new content doesn't pull them down; a "Jump to latest" button appears instead.
 */
export function MessageList({ conversation, onRetry, onStartNew }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const [showJump, setShowJump] = useState(false)
  const { messages, waitingSince, failure } = conversation
  const draft = useStreamDrafts((s) => s.drafts[conversation.id])
  const last = messages.at(-1)
  const loadingHistory = conversation.historyLoaded === false && !failure

  function scrollToBottom(behavior: ScrollBehavior) {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior })
  }

  // A conversation opens at its newest message. (ChatPage gives each conversation its own list,
  // so this runs again, with fresh state, when another chat is opened.)
  useLayoutEffect(() => {
    scrollToBottom('instant')
  }, [])

  // Follow new content when the person is at the bottom, or has just sent a message.
  useLayoutEffect(() => {
    if (nearBottom.current || last?.role === 'user') scrollToBottom('instant')
  }, [messages.length, waitingSince, failure, last?.role, draft?.text, draft?.toolCalls])

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        data-testid="message-scroll"
        onScroll={(event) => {
          const el = event.currentTarget
          const isNear = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM
          nearBottom.current = isNear
          setShowJump(!isNear)
        }}
        className="h-full overflow-y-auto"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
          {loadingHistory && (
            <p role="status" className="text-[14px] text-muted">
              Loading this chat's messages…
            </p>
          )}
          {messages.map((m) => (
            <MessageBubble key={m.id} message={m} />
          ))}
          {/* A streaming answer as it arrives (only when the backend streams, contract §4.3). */}
          {waitingSince !== null && draft && (draft.text || draft.toolCalls.length > 0) && (
            <div className="flex gap-3" data-role="assistant-draft">
              <JarvisMark size={28} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="sr-only">Jarvis is answering: </span>
                <ToolCallIndicator calls={draft.toolCalls} />
                {draft.text && <MarkdownMessage content={draft.text} />}
              </div>
            </div>
          )}
          {waitingSince !== null && <WorkingIndicator since={waitingSince} />}
          {waitingSince === null && failure && (
            <FailureNotice failure={failure} onRetry={onRetry} onStartNew={onStartNew} />
          )}
        </div>
      </div>

      {showJump && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-3 left-1/2 inline-flex h-9 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-panel px-3.5 text-[13px] font-medium shadow-lg shadow-black/40 transition-colors hover:border-muted"
        >
          <ArrowDown className="size-4" aria-hidden="true" />
          Jump to latest
        </button>
      )}
    </div>
  )
}
