import type { ChatMessage, Conversation } from './types'

// Matching a conversation's server copy (contract §4.2) with the browser's copy.
//
// The rule that matters most: a question the server never received must never disappear. The
// server copy only replaces the browser's when it is at least as complete, and an unanswered local
// question is kept (and stays retryable) unless the server shows that exact question, answered.

type ServerMessage = Omit<ChatMessage, 'id'>

export interface Reconciled {
  messages: ChatMessage[]
  /** The unanswered local question was found on the server with an answer after it. */
  answered: boolean
}

const userCount = (messages: readonly { role: string }[]) => messages.filter((m) => m.role === 'user').length

/** The local question still waiting for an answer (last message is the person's, and it failed or is waiting). */
export function pendingQuestion(c: Conversation): ChatMessage | null {
  const last = c.messages.at(-1)
  return last?.role === 'user' && (c.failure !== null || c.waitingSince !== null) ? last : null
}

/**
 * Where the pending question is in the server's list, or -1.
 * With ids on both sides (contract §4.5) they must match. Otherwise the text must match AND it must be
 * the same question by position (the Nth question on both sides), so an identical earlier question that
 * was answered long ago is not mistaken for this one.
 */
function findOnServer(server: readonly ServerMessage[], pending: ChatMessage, ordinal: number): number {
  for (let i = server.length - 1; i >= 0; i--) {
    const m = server[i]
    if (m.role !== 'user') continue
    if (pending.clientMessageId && m.clientMessageId) {
      if (m.clientMessageId === pending.clientMessageId) return i
      continue
    }
    if (m.content.trim() === pending.content.trim() && userCount(server.slice(0, i + 1)) === ordinal) return i
  }
  return -1
}

export function reconcileWithServer(
  local: Conversation,
  server: readonly ServerMessage[],
  makeId: () => string,
): Reconciled {
  const withIds = (list: readonly ServerMessage[]) => list.map((m) => ({ ...m, id: makeId() }))
  const pending = pendingQuestion(local)
  const confirmedLocal = pending ? local.messages.slice(0, -1) : local.messages

  // The server knows less than this browser already showed (e.g. it lost messages): keep the browser copy.
  if (userCount(server) < userCount(confirmedLocal)) return { messages: local.messages, answered: false }

  if (!pending) return { messages: withIds(server), answered: false }

  const index = findOnServer(server, pending, userCount(local.messages))
  if (index === -1) {
    // The server never received the question: keep it, after the server's copy, so Retry can send it.
    return { messages: [...withIds(server), pending], answered: false }
  }
  const answered = server[index + 1]?.role === 'assistant'
  return { messages: withIds(server), answered }
}
