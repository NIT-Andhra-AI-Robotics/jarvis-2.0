import { isRecord, restoreToolCalls } from './toolCalls'
import type { ChatMessage, Conversation, Failure, FailureKind } from './types'

// Reading chats back from browser storage, and merging changes made in another tab.
// Storage can be old, damaged or edited by hand, so nothing read from it is trusted: every
// conversation and message is checked, and anything that isn't well formed is skipped instead of
// being allowed to crash the page.

/** What is saved per person: the conversations, plus what was removed (so other tabs and the server list don't bring it back). */
export interface SavedChats {
  conversations: Conversation[]
  removed: Removed
}

/** Conversations removed from this browser, by local id and by server session id. */
export interface Removed {
  ids: string[]
  sessions: string[]
}

/** How many removals are remembered (oldest are forgotten first). */
export const MAX_REMOVED = 500

const FAILURE_KINDS: readonly FailureKind[] = ['error', 'timeout', 'stopped', 'interrupted', 'lost']

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-MAX_REMOVED) : []
}

function restoreMessage(value: unknown, index: number, conversationId: string): ChatMessage | null {
  if (!isRecord(value)) return null
  const role = value.role === 'user' || value.role === 'assistant' ? value.role : null
  const content = str(value.content)
  if (!role || content === undefined) return null
  const clientMessageId = str(value.clientMessageId)
  return {
    id: str(value.id) || `${conversationId}-m${index}`,
    role,
    content,
    createdAt: num(value.createdAt, 0),
    toolCalls: role === 'assistant' ? restoreToolCalls(value.toolCalls) : [],
    ...(clientMessageId ? { clientMessageId } : {}),
  }
}

function restoreFailure(value: unknown): Failure | null {
  if (!isRecord(value)) return null
  const kind = FAILURE_KINDS.find((k) => k === value.kind)
  const message = str(value.message)
  return kind && message ? { kind, message } : null
}

function restoreConversation(value: unknown, interruptedText: string): Conversation | null {
  if (!isRecord(value)) return null
  const id = str(value.id)
  const title = str(value.title)
  if (!id || title === undefined || !Array.isArray(value.messages)) return null
  const messages = value.messages
    .map((m, i) => restoreMessage(m, i, id))
    .filter((m): m is ChatMessage => m !== null)
  const createdAt = num(value.createdAt, 0)
  return {
    id,
    sessionId: str(value.sessionId) ?? null,
    title: title || 'Untitled chat',
    createdAt,
    updatedAt: num(value.updatedAt, createdAt),
    messages,
    // A wait can't continue after loading; restoring it as "waiting" would show a timer forever.
    waitingSince: null,
    failure:
      value.waitingSince !== null && value.waitingSince !== undefined && !value.failure
        ? { kind: 'interrupted', message: interruptedText }
        : restoreFailure(value.failure),
    pendingMessageId: str(value.pendingMessageId) ?? null,
    ...(value.historyLoaded === false ? { historyLoaded: false } : {}),
  }
}

/**
 * Checks what was read from storage. Returns null when it isn't chat data at all (then nothing is
 * loaded); otherwise the valid conversations, with damaged ones and damaged messages left out.
 */
export function restoreSaved(value: unknown, interruptedText = ''): SavedChats | null {
  if (!isRecord(value) || !Array.isArray(value.conversations)) return null
  const seen = new Set<string>()
  const conversations = value.conversations
    .map((c) => restoreConversation(c, interruptedText))
    .filter((c): c is Conversation => c !== null && !seen.has(c.id) && Boolean(seen.add(c.id)))
  const removed = isRecord(value.removed) ? value.removed : {}
  return { conversations, removed: { ids: strings(removed.ids), sessions: strings(removed.sessions) } }
}

/** Reads the stored JSON string (zustand's { state, version } wrapper). null if missing or unreadable. */
export function parseStored(json: string | null, interruptedText = ''): SavedChats | null {
  if (!json) return null
  try {
    const parsed: unknown = JSON.parse(json)
    return restoreSaved(isRecord(parsed) ? parsed.state : null, interruptedText)
  } catch {
    return null
  }
}

function unionRemoved(a: Removed, b: Removed): Removed {
  return {
    ids: [...new Set([...a.ids, ...b.ids])].slice(-MAX_REMOVED),
    sessions: [...new Set([...a.sessions, ...b.sessions])].slice(-MAX_REMOVED),
  }
}

/**
 * Combines another tab's save with this tab's chats:
 * - for a chat both tabs have, the newer copy wins (later updatedAt; on a tie, the one with more
 *   messages, else the other tab's); a chat this tab is still waiting on always keeps this tab's copy;
 * - chats only this tab has (just created here) are kept, unless the other tab removed them;
 * - a removal in either tab wins over the chat still being listed elsewhere.
 * `needsSave` is true when this tab has something the other tab's save lacks, so it should save back.
 */
export function mergeFromOtherTab(
  mine: SavedChats,
  theirs: SavedChats,
  waitingIds: ReadonlySet<string>,
): SavedChats & { needsSave: boolean } {
  const removed = unionRemoved(mine.removed, theirs.removed)
  const isRemoved = (c: Conversation) =>
    removed.ids.includes(c.id) || (c.sessionId !== null && removed.sessions.includes(c.sessionId))
  const local = new Map(mine.conversations.map((c) => [c.id, c]))
  const theirIds = new Set(theirs.conversations.map((c) => c.id))

  let keptMine = 0
  const pick = (theirCopy: Conversation): Conversation => {
    const myCopy = local.get(theirCopy.id)
    if (!myCopy) return theirCopy
    const mineIsNewer =
      waitingIds.has(theirCopy.id) ||
      myCopy.updatedAt > theirCopy.updatedAt ||
      (myCopy.updatedAt === theirCopy.updatedAt && myCopy.messages.length > theirCopy.messages.length)
    if (!mineIsNewer) return theirCopy
    if (!waitingIds.has(theirCopy.id)) keptMine++
    return myCopy
  }
  const merged = theirs.conversations.map(pick).filter((c) => waitingIds.has(c.id) || !isRemoved(c))
  const onlyMine = mine.conversations.filter((c) => !theirIds.has(c.id) && (waitingIds.has(c.id) || !isRemoved(c)))

  const conversations = [...onlyMine, ...merged].sort((a, b) => b.updatedAt - a.updatedAt)
  const needsSave = onlyMine.length > 0 || keptMine > 0 || removed.ids.length !== theirs.removed.ids.length
  return { conversations, removed, needsSave }
}

/** Adds a removal (keeping only the latest MAX_REMOVED). */
export function addRemoved(removed: Removed, conversation: Conversation): Removed {
  return {
    ids: [...removed.ids.filter((id) => id !== conversation.id), conversation.id].slice(-MAX_REMOVED),
    sessions: conversation.sessionId
      ? [...removed.sessions.filter((s) => s !== conversation.sessionId), conversation.sessionId].slice(-MAX_REMOVED)
      : removed.sessions,
  }
}

/** Combines chats saved by the earlier single-list build with the guest list (guest copy wins on the same id). */
export function combineLegacy(guest: SavedChats | null, legacy: SavedChats): SavedChats {
  if (!guest) return legacy
  const known = new Set(guest.conversations.map((c) => c.id))
  return {
    conversations: [...guest.conversations, ...legacy.conversations.filter((c) => !known.has(c.id))],
    removed: unionRemoved(guest.removed, legacy.removed),
  }
}
