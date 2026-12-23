import { useLayoutEffect, type KeyboardEvent, type RefObject } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { env } from '@/lib/env'
import { cn } from '@/lib/utils'

interface ComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  /** Waiting for Jarvis's answer: typing is allowed, sending is not, Stop is shown. */
  waiting: boolean
  /** The conversation can't continue (the server lost it). */
  locked: boolean
  textareaRef: RefObject<HTMLTextAreaElement | null>
}

/** The message box. Enter sends, Shift+Enter adds a new line. */
export function Composer({ value, onChange, onSend, onStop, waiting, locked, textareaRef }: ComposerProps) {
  const canSend = value.trim().length > 0 && !waiting && !locked

  // Grow with the text up to a limit (max-h in the class), then scroll inside.
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value, textareaRef])

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // While an input method (e.g. for Hindi or Telugu) is still building a word, Enter confirms
    // the word instead of sending. keyCode 229 covers browsers that don't set isComposing.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (canSend) onSend()
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (canSend) onSend()
      }}
      className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-5"
    >
      <div
        className={cn(
          'flex items-end gap-2 rounded-[16px] border border-line bg-field p-1.5 pl-3 transition-colors',
          'focus-within:border-arc/70 focus-within:ring-1 focus-within:ring-arc/70',
          // A locked chat can't be typed in, so it must not look focused or active.
          locked && 'border-line bg-panel/40 opacity-70 focus-within:border-line focus-within:ring-0',
        )}
      >
        <label htmlFor="chat-input" className="sr-only">
          Message Jarvis
        </label>
        <textarea
          id="chat-input"
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={locked}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-describedby="chat-input-hint"
          placeholder={locked ? "This chat can't continue. Start a new chat." : 'Message Jarvis'}
          // text-base on phones stops iOS zooming in when the box is focused.
          className="max-h-52 min-h-11 flex-1 resize-none bg-transparent py-2.5 text-base leading-normal text-ink outline-none placeholder:text-muted/80 focus-visible:outline-none disabled:cursor-not-allowed sm:text-[15px]"
        />
        {/* Different keys make React swap the element instead of reusing it. Reusing it would turn the
            Stop button into the Send (submit) button in the middle of the click and send the typed text. */}
        {waiting ? (
          <button
            key="stop"
            type="button"
            onClick={onStop}
            className="grid size-11 shrink-0 place-items-center rounded-[12px] border border-amber/60 text-amber transition-colors hover:bg-amber/10"
          >
            <Square className="size-4 fill-current" aria-hidden="true" />
            <span className="sr-only">Stop waiting</span>
          </button>
        ) : (
          <button
            key="send"
            type="submit"
            disabled={!canSend}
            className="grid size-11 shrink-0 place-items-center rounded-[12px] bg-ink text-hull transition-colors hover:bg-white disabled:cursor-not-allowed disabled:bg-ink/25 disabled:text-hull/70"
          >
            <ArrowUp className="size-5" aria-hidden="true" />
            <span className="sr-only">Send message</span>
          </button>
        )}
      </div>
      <p id="chat-input-hint" className="mt-2 px-1 text-[12.5px] leading-snug text-muted">
        {locked
          ? "This chat can't continue. Use \"Start a new chat with this message\" above, or New chat."
          : waiting
            ? env.chatCancel
              ? 'Stop asks Jarvis to stop working on this message.'
              : 'Stop only stops the app waiting. Jarvis may still finish on the server, and that answer would not appear here.'
            : 'Enter sends. Shift+Enter adds a new line.'}
      </p>
    </form>
  )
}
