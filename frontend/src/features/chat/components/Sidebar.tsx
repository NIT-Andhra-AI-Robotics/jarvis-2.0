import { useState } from 'react'
import { Link } from 'react-router'
import { FileText, MoreHorizontal, SquarePen, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { JarvisMark, Wordmark } from '@/components/ui/Logo'
import { AccountPanel } from '@/features/auth/components/AccountPanel'
import { useAuth } from '@/features/auth/session'
import { env } from '@/lib/env'
import { cn } from '@/lib/utils'
import { useChatStore } from '../store'
import type { Conversation } from '../types'

interface SidebarProps {
  /** Called after choosing a chat or starting a new one (closes the menu on phones). */
  onNavigate?: () => void
}

/** The list of chats saved in this browser, the New chat button and the link to Documents. */
export function Sidebar({ onNavigate }: SidebarProps) {
  const conversations = useChatStore((s) => s.conversations)
  const activeId = useChatStore((s) => s.activeId)
  const selectConversation = useChatStore((s) => s.selectConversation)
  const newChat = useChatStore((s) => s.newChat)
  const remove = useChatStore((s) => s.remove)
  const [removing, setRemoving] = useState<Conversation | null>(null)
  const signedIn = useAuth((s) => s.status === 'signed-in')

  const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
        <JarvisMark size={24} />
        <Wordmark className="text-[17px]" />
      </div>

      <div className="px-3">
        <button
          type="button"
          onClick={() => {
            newChat()
            onNavigate?.()
          }}
          className="flex h-10 w-full items-center gap-2.5 rounded-[10px] border border-line px-3 text-[14px] font-medium transition-colors hover:border-muted hover:bg-hull"
        >
          <SquarePen className="size-4 text-arc" aria-hidden="true" />
          New chat
        </button>
      </div>

      <nav aria-labelledby="chat-list-title" className="mt-5 flex min-h-0 flex-1 flex-col">
        <h2 id="chat-list-title" className="px-5 text-[13px] font-medium text-muted">
          Chats
        </h2>
        {sorted.length === 0 ? (
          <p className="px-5 pt-2 text-[13.5px] text-muted">No chats yet. Your first message starts one.</p>
        ) : (
          <ul className="mt-1.5 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-3">
            {sorted.map((c) => {
              const active = c.id === activeId
              return (
                <li key={c.id} className="group relative flex items-center">
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      selectConversation(c.id)
                      onNavigate?.()
                    }}
                    className={cn(
                      'flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[8px] pr-10 pl-3 text-left text-[14px] transition-colors',
                      active ? 'bg-arc/12 text-ink' : 'text-ink/80 hover:bg-hull hover:text-ink',
                    )}
                  >
                    <span className="truncate">{c.title}</span>
                    {c.waitingSince !== null && (
                      <span className="size-2 shrink-0 rounded-full bg-amber" title="Jarvis is working">
                        <span className="sr-only">(Jarvis is working)</span>
                      </span>
                    )}
                    {c.waitingSince === null && c.failure && c.failure.kind !== 'stopped' && (
                      <span className="size-2 shrink-0 rounded-full bg-danger" title="No answer">
                        <span className="sr-only">(no answer)</span>
                      </span>
                    )}
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className={cn(
                        'absolute right-1 grid size-8 place-items-center rounded-[6px] text-muted transition-opacity hover:bg-panel hover:text-ink',
                        'data-[state=open]:opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100',
                        active && 'lg:opacity-100',
                      )}
                    >
                      <MoreHorizontal className="size-4" aria-hidden="true" />
                      <span className="sr-only">Options for {c.title}</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(c)}>
                        <Trash2 aria-hidden="true" />
                        Remove from this browser
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              )
            })}
          </ul>
        )}
      </nav>

      <div className="shrink-0 border-t border-line p-3">
        <Link
          to="/documents"
          className="flex h-10 items-center gap-2.5 rounded-[8px] px-3 text-[14px] text-ink/90 transition-colors hover:bg-hull hover:text-ink"
        >
          <FileText className="size-4 text-arc" aria-hidden="true" />
          Documents
        </Link>
        <p className="mt-1.5 px-3 text-[12.5px] leading-snug text-muted">
          {env.chatServerHistory && signedIn
            ? 'Your chats are kept on the Jarvis server, with a copy in this browser.'
            : signedIn
              ? "Your chats are saved in this browser only, separately for each account. They don't appear on other devices."
              : "Guest chats are saved in this browser only. They don't appear on other devices, and clearing browser data removes them."}
        </p>
      </div>
      <AccountPanel />

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove this chat from this browser?</DialogTitle>
            <DialogDescription>
              “{removing?.title}” will be removed from the chat list in this browser. This doesn't delete anything on
              the Jarvis server, and it can't be undone.
              {removing?.waitingSince != null && ' Jarvis is still working on it; the app will stop waiting.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" className="w-auto" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              className="w-auto bg-danger text-hull hover:bg-danger/90"
              onClick={() => {
                if (removing) remove(removing.id)
                setRemoving(null)
              }}
            >
              Remove from this browser
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
