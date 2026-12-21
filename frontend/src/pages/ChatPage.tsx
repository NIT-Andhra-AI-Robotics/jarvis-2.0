import { useLayoutEffect, useRef, useState } from 'react'
import { Menu } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Composer } from '@/features/chat/components/Composer'
import { EmptyState } from '@/features/chat/components/EmptyState'
import { MessageList } from '@/features/chat/components/MessageList'
import { Sidebar } from '@/features/chat/components/Sidebar'
import { useAuth } from '@/features/auth/session'
import { useChatStore } from '@/features/chat/store'

// The chat screen: chats on the left (a slide-in menu on phones and tablets), the open chat on the right.
// It talks to the real backend only (docs/api-contract.md §2). The router lets only signed-in people and
// guests in (RequireAccess); each of them has their own saved chats.

/** Key for the unsent text of a new, not yet created chat. */
const NEW_CHAT = 'new'

export function ChatPage() {
  // Whose chats to show. Guests share one browser-only list; each signed-in person has their own.
  const owner = useAuth((s) => (s.status === 'signed-in' && s.user ? `user:${s.user.id}` : 'guest'))
  const loadedOwner = useChatStore((s) => s.owner)
  const openFor = useChatStore((s) => s.openFor)
  useLayoutEffect(() => openFor(owner), [owner, openFor])

  const conversation = useChatStore((s) => s.conversations.find((c) => c.id === s.activeId))
  const send = useChatStore((s) => s.send)
  const retry = useChatStore((s) => s.retry)
  const stop = useChatStore((s) => s.stop)
  const newChat = useChatStore((s) => s.newChat)

  const [menuOpen, setMenuOpen] = useState(false)
  // Unsent text per chat, so switching chats doesn't lose what was typed.
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const draftKey = conversation?.id ?? NEW_CHAT
  const draft = drafts[draftKey] ?? ''
  const setDraft = (key: string, value: string) => setDrafts((d) => ({ ...d, [key]: value }))

  const waiting = conversation?.waitingSince != null
  const lost = conversation?.failure?.kind === 'lost'
  const title = conversation?.title ?? 'New chat'

  function handleSend() {
    send(draft)
    setDraft(draftKey, '')
    // A new chat gets its id when sent; clear the shared "new chat" draft too.
    if (!conversation) setDraft(NEW_CHAT, '')
  }

  function fillComposer(text: string) {
    setDraft(draftKey, text)
    textareaRef.current?.focus()
  }

  function startNewWithLastMessage() {
    const lastUserMessage = conversation?.messages.findLast((m) => m.role === 'user')
    newChat()
    setDraft(NEW_CHAT, lastUserMessage?.content ?? '')
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  // Short, polite updates for screen readers (the full answer is in the message list).
  const announcement = waiting
    ? 'Jarvis is working on your message.'
    : conversation?.messages.at(-1)?.role === 'assistant'
      ? 'Jarvis answered.'
      : ''

  // For one moment after sign-in changes, the previous person's chats are being swapped out.
  if (loadedOwner !== owner) return null

  return (
    <div className="flex h-dvh overflow-hidden">
      <title>{`${title} – Jarvis`}</title>

      <aside aria-label="Chats" className="hidden w-72 shrink-0 border-r border-line bg-panel lg:block">
        <Sidebar />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-5">
          {/* Phones and tablets: the chat list slides in from the left. */}
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger className="grid size-11 shrink-0 place-items-center rounded-[10px] text-muted transition-colors hover:bg-panel hover:text-ink lg:hidden">
              <Menu className="size-5" aria-hidden="true" />
              <span className="sr-only">Open chats menu</span>
            </SheetTrigger>
            <SheetContent>
              <SheetTitle>Chats</SheetTitle>
              <SheetDescription>Your chats, a new chat and the Documents page.</SheetDescription>
              <Sidebar onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          <h1 className="min-w-0 truncate font-display text-[16px] font-semibold">{title}</h1>
        </header>

        <main className="flex min-h-0 flex-1 flex-col">
          {conversation ? (
            <MessageList
              key={conversation.id}
              conversation={conversation}
              onRetry={() => retry(conversation.id)}
              onStartNew={startNewWithLastMessage}
            />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <EmptyState onPick={fillComposer} />
            </div>
          )}

          <Composer
            value={draft}
            onChange={(value) => setDraft(draftKey, value)}
            onSend={handleSend}
            onStop={() => conversation && stop(conversation.id)}
            waiting={waiting}
            locked={lost}
            textareaRef={textareaRef}
          />
          <p className="sr-only" aria-live="polite">
            {announcement}
          </p>
        </main>
      </div>
    </div>
  )
}
