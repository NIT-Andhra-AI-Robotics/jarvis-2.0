import { isAxiosError, isCancel } from 'axios'
import { create } from 'zustand'
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware'
import { useAuth } from '@/features/auth/session'
import { env } from '@/lib/env'
import { toFriendlyError } from '@/lib/errors'
import {
  cancelMessage,
  createSession,
  getSessionMessages,
  listSessions,
  sendMessage,
  StreamTimeoutError,
  streamMessage,
  UnexpectedResponseError,
  type Answer,
} from './api'
import { reconcileWithServer } from './history'
import {
  addRemoved,
  combineLegacy,
  mergeFromOtherTab,
  parseStored,
  restoreSaved,
  type Removed,
  type SavedChats,
} from './persistence'
import { parseToolCalls } from './toolCalls'
import type { ChatMessage, Conversation, Failure, StreamDraft } from './types'

// The chat's state: whose chats are open, the conversations, which one is open, and the message
// being waited on.
//
// Storage: each person's chats are saved in this browser under their own key
// ("jarvis-chat:guest" or "jarvis-chat:user:<id>"), so people sharing a browser don't see each
// other's chats. Which chat is open is remembered per tab (sessionStorage). Everything read back
// from storage is checked first (persistence.ts).
// When the backend can list conversations (contract §4.2, VITE_CHAT_SERVER_HISTORY), the server's
// list and messages are loaded too (history.ts decides how they combine with the browser's copy).

const STORAGE_PREFIX = 'jarvis-chat'
/** The single key Stage 2 used before chats were separated per person. Moved to the guest key once. */
const LEGACY_KEY = 'jarvis-chat'

export const FAILURE_TEXT = {
  stopped:
    "Stopped waiting. This only stops the app waiting: Jarvis may still finish on the server, but that answer can't be shown here. Retry sends the message again.",
  stoppedOnServer: 'Stopped. Jarvis was asked to stop working on this message. Retry sends it again.',
  interrupted: env.chatServerHistory
    ? "Jarvis's answer didn't arrive in this tab (the page was reloaded, or the chat is still waiting in another tab). Retry first checks the server for an answer, then sends the message again if there is none."
    : "Jarvis's answer didn't arrive in this tab. If this chat is still waiting in another tab, the answer will show up when it arrives. If the page was closed or reloaded, that answer can't be loaded here. Retry sends the message again.",
  timeout:
    "Jarvis didn't answer within 3 minutes. It may still be working on the server, but the app has stopped waiting. Retry sends the message again.",
  lost: "The Jarvis server no longer has this conversation, so it can't continue. Your messages are still saved in this browser. Start a new chat to keep going.",
  historyFailed: "Couldn't load this chat's messages from the server. Retry loads them again.",
} as const

const GUEST_NOT_ALLOWED = 'This Jarvis server only answers signed-in users. Sign in to chat.'

/** Messages for chat requests that differ from the app-wide defaults. */
const CHAT_ERRORS = {
  401: 'Your sign-in has ended. Sign in again to keep chatting.',
  403: "You don't have access to this conversation.",
  429: 'Jarvis is busy right now. Wait a moment, then retry.',
}

/** Work in progress per conversation (a request, or Retry's server check). Kept outside the saved state. */
const waiting = new Map<string, AbortController>()

/**
 * True once the page starts closing or reloading. The browser then cancels open requests, which would
 * otherwise be recorded as "can't reach the server" over the correct "interrupted" state.
 */
let leavingPage = false
if (typeof window !== 'undefined') {
  const leaving = () => {
    leavingPage = true
  }
  window.addEventListener('beforeunload', leaving)
  window.addEventListener('pagehide', leaving)
  window.addEventListener('pageshow', () => {
    leavingPage = false
  })
}

function newId(): string {
  // randomUUID needs a secure page (https or localhost); the fallback keeps plain-http LAN testing working.
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

/** A short title from the first message: first line, single spaces, at most 60 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0].replace(/\s+/g, ' ')
  return line.length > 60 ? `${line.slice(0, 59)}…` : line
}

function message(
  role: ChatMessage['role'],
  content: string,
  toolCalls: ChatMessage['toolCalls'] = [],
  clientMessageId?: string | null,
): ChatMessage {
  return { id: newId(), role, content, createdAt: Date.now(), toolCalls, ...(clientMessageId ? { clientMessageId } : {}) }
}

// ---------------------------------------------------------------------------------------------
// Streaming drafts: the half-arrived answer is kept in its own store, which is never saved, so the
// many small updates while an answer streams in don't rewrite the saved chats each time.

interface DraftState {
  drafts: Record<string, StreamDraft>
}

export const useStreamDrafts = create<DraftState>()(() => ({ drafts: {} }))

function setDraft(id: string, draft: StreamDraft | null) {
  useStreamDrafts.setState((s) => {
    const drafts = { ...s.drafts }
    if (draft) drafts[id] = draft
    else delete drafts[id]
    return { drafts }
  })
}

// ---------------------------------------------------------------------------------------------
// Browser storage

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback // storage missing or full (e.g. private browsing): chat still works, it just isn't saved
  }
}

/** Whose chats are loaded. null while nobody's are (writes are then switched off). */
let ownerKey: string | null = null
/** True while applying a change made in another tab, so it isn't written straight back. */
let applyingRemote = false

const storageKey = (owner: string) => `${STORAGE_PREFIX}:${owner}`
const activeKey = (owner: string) => `${STORAGE_PREFIX}-active:${owner}`

const ownerStorage: StateStorage = {
  getItem: () => (ownerKey ? safe(() => localStorage.getItem(storageKey(ownerKey!)), null) : null),
  setItem: (_name, value) => {
    if (ownerKey && !applyingRemote) safe(() => localStorage.setItem(storageKey(ownerKey!), value), undefined)
  },
  removeItem: () => {
    if (ownerKey) safe(() => localStorage.removeItem(storageKey(ownerKey!)), undefined)
  },
}

/**
 * Moves chats saved by the earlier single-list build into the guest's list. Both lists are combined
 * (nothing is overwritten), and the old copy is only deleted after the combined list was saved.
 */
function migrateLegacyChats() {
  safe(() => {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (raw === null) return
    const legacy = parseStored(raw, FAILURE_TEXT.interrupted)
    if (!legacy) return // unreadable: left untouched rather than deleted
    const guest = parseStored(localStorage.getItem(storageKey('guest')), FAILURE_TEXT.interrupted)
    const combined = combineLegacy(guest, legacy)
    localStorage.setItem(storageKey('guest'), JSON.stringify({ state: combined, version: 1 }))
    localStorage.removeItem(LEGACY_KEY)
  }, undefined)
}

/** What gets saved: a message still being waited on is saved as "interrupted" (a reload can't resume it). */
function forSaving(c: Conversation): Conversation {
  return c.waitingSince === null
    ? c
    : { ...c, waitingSince: null, failure: { kind: 'interrupted', message: FAILURE_TEXT.interrupted } }
}

// ---------------------------------------------------------------------------------------------

interface ChatState {
  /** Whose chats are loaded: "guest" or "user:<id>". null before the chat page has opened them. */
  owner: string | null
  conversations: Conversation[]
  /** Conversations removed from this browser (so other tabs and the server list don't bring them back). */
  removed: Removed
  /** The open conversation. null = a new, empty chat (created when its first message is sent). */
  activeId: string | null

  /** Loads one person's chats (and stops anything still waiting for the previous person). */
  openFor: (owner: string) => void
  selectConversation: (id: string) => void
  newChat: () => void
  /** Sends a message in the open conversation, starting one if needed. */
  send: (text: string) => void
  /** Sends the last unanswered message again (with server history: checks the server for an answer first). */
  retry: (id: string) => void
  /** Stops waiting for an answer. With contract §4.5 the server is asked to stop too; otherwise it isn't told. */
  stop: (id: string) => void
  /** Removes a conversation from this browser. Nothing is deleted on the server. */
  remove: (id: string) => void
}

const NO_REMOVALS: Removed = { ids: [], sessions: [] }

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => {
      const find = (id: string) => get().conversations.find((c) => c.id === id)

      const update = (id: string, change: (c: Conversation) => Partial<Conversation>) =>
        set((state) => ({
          conversations: state.conversations.map((c) => (c.id === id ? { ...c, ...change(c) } : c)),
        }))

      const fail = (id: string, failure: Failure) => {
        setDraft(id, null)
        update(id, () => ({ waitingSince: null, failure }))
      }

      /** Starts tracking work for a conversation; returns its controller (Stop and Remove abort it). */
      function track(id: string): AbortController {
        waiting.get(id)?.abort()
        const controller = new AbortController()
        waiting.set(id, controller)
        return controller
      }

      function untrack(id: string, controller: AbortController) {
        if (waiting.get(id) === controller) waiting.delete(id)
      }

      /**
       * The server said 401. A signed-in person's session is over: the page then sends them to sign in.
       * A guest is told that this server only answers signed-in users. Returns true if handled.
       */
      function handleUnauthorized(error: unknown, id?: string): boolean {
        if (toFriendlyError(error).status !== 401) return false
        if (useAuth.getState().status === 'signed-in') useAuth.getState().sessionExpired()
        else if (id) fail(id, { kind: 'error', message: GUEST_NOT_ALLOWED })
        return true
      }

      /** Streams the answer (contract §4.3), showing text and tool activity as they arrive. */
      async function streamAnswer(id: string, sessionId: string, text: string, signal: AbortSignal) {
        const tools = new Map<string, Record<string, unknown>>()
        const draft: StreamDraft = { text: '', toolCalls: [] }
        const show = () => setDraft(id, { text: draft.text, toolCalls: draft.toolCalls })
        show()
        return streamMessage(sessionId, text, find(id)?.pendingMessageId ?? null, signal, {
          onToolStarted: (raw) => {
            const key = typeof raw.id === 'string' ? raw.id : `tool-${tools.size}`
            tools.set(key, { ...raw, status: 'running' })
            // The same strict parser as for finished answers: only what the backend sent is shown.
            draft.toolCalls = parseToolCalls([...tools.values()])
            show()
          },
          onToolFinished: (raw) => {
            const key = typeof raw.id === 'string' ? raw.id : ''
            // A "finished" event for a tool that never started is shown only if it carries its own name.
            tools.set(key || `tool-${tools.size}`, { ...tools.get(key), ...raw })
            draft.toolCalls = parseToolCalls([...tools.values()])
            show()
          },
          onDelta: (piece) => {
            draft.text += piece
            show()
          },
        })
      }

      /** Creates the server session if needed, sends the text and stores the answer or the reason it failed. */
      async function ask(id: string, text: string) {
        const controller = track(id)
        setDraft(id, null)
        update(id, () => ({ waitingSince: Date.now(), failure: null }))
        let step: 'session' | 'message' = 'session'

        try {
          let sessionId = find(id)?.sessionId ?? null
          if (!sessionId) {
            sessionId = await createSession(controller.signal)
            const created = sessionId
            update(id, () => ({ sessionId: created }))
          }
          step = 'message'
          const result: Answer = env.chatStreaming
            ? await streamAnswer(id, sessionId, text, controller.signal)
            : await sendMessage(sessionId, text, find(id)?.pendingMessageId ?? null, controller.signal)
          if (controller.signal.aborted) return
          setDraft(id, null)
          update(id, (c) => ({
            messages: [...c.messages, message('assistant', result.answer, result.toolCalls)],
            waitingSince: null,
            failure: null,
            pendingMessageId: null,
            updatedAt: Date.now(),
          }))
        } catch (error) {
          // Stop (or removing the chat, or switching person) already recorded what happened.
          if (controller.signal.aborted || isCancel(error)) return
          // A page that is closing keeps its saved "interrupted" state: wait a moment, and if the page
          // is still here after all (e.g. the navigation was a download), record the error as usual.
          if (leavingPage) await new Promise((resolve) => window.setTimeout(resolve, 1000))
          if (handleUnauthorized(error, id)) return

          if (error instanceof UnexpectedResponseError) {
            fail(id, { kind: 'error', message: error.message })
          } else if (
            error instanceof StreamTimeoutError ||
            (isAxiosError(error) && (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'))
          ) {
            fail(id, { kind: 'timeout', message: FAILURE_TEXT.timeout })
          } else if (step === 'message' && toFriendlyError(error).status === 404) {
            fail(id, { kind: 'lost', message: FAILURE_TEXT.lost })
          } else {
            fail(id, { kind: 'error', message: toFriendlyError(error, CHAT_ERRORS).message })
          }
        } finally {
          untrack(id, controller)
        }
      }

      /**
       * Loads a conversation's messages from the server (contract §4.2) and combines them with the
       * browser's copy (history.ts): a question the server never received is kept. Returns true if the
       * server already answered the conversation's unanswered question.
       */
      async function loadFromServer(id: string, signal?: AbortSignal): Promise<boolean> {
        const sessionId = find(id)?.sessionId
        if (!env.chatServerHistory || !sessionId) return false
        try {
          const loaded = await getSessionMessages(sessionId, signal)
          if (signal?.aborted) return false
          const current = find(id)
          if (!current) return false
          const { messages, answered } = reconcileWithServer(current, loaded, newId)
          update(id, (c) => ({
            messages,
            historyLoaded: true,
            // An answer on the server settles an interrupted/stopped/timed-out question.
            failure: answered ? null : c.failure,
            pendingMessageId: answered ? null : c.pendingMessageId,
            updatedAt: Math.max(c.updatedAt, messages.at(-1)?.createdAt ?? 0),
          }))
          return answered
        } catch (error) {
          if (signal?.aborted || isCancel(error)) return false
          if (handleUnauthorized(error, id)) return false
          if (toFriendlyError(error).status === 404) fail(id, { kind: 'lost', message: FAILURE_TEXT.lost })
          else if (find(id)?.historyLoaded === false) fail(id, { kind: 'error', message: FAILURE_TEXT.historyFailed })
          return false
        }
      }

      /** Adds conversations the server has but this browser doesn't, except ones removed here (contract §4.2). */
      async function syncList(owner: string) {
        try {
          const sessions = await listSessions()
          if (get().owner !== owner) return
          set((state) => {
            const known = new Set(state.conversations.map((c) => c.sessionId))
            const added: Conversation[] = sessions
              .filter((s) => !known.has(s.sessionId) && !state.removed.sessions.includes(s.sessionId))
              .map((s) => ({
                id: newId(),
                sessionId: s.sessionId,
                title: s.title ?? 'Untitled chat',
                createdAt: s.createdAt,
                updatedAt: s.updatedAt,
                messages: [],
                waitingSince: null,
                failure: null,
                historyLoaded: false,
              }))
            return added.length ? { conversations: [...state.conversations, ...added] } : {}
          })
        } catch (error) {
          handleUnauthorized(error) // otherwise the browser's own list still works
        }
      }

      /** On opening a chat: fetch its messages if they were never loaded or the last answer went missing. */
      function refreshIfNeeded(id: string | null) {
        const c = id ? find(id) : undefined
        if (!c || !env.chatServerHistory || !c.sessionId || waiting.has(c.id)) return
        const missing = c.failure && ['interrupted', 'stopped', 'timeout'].includes(c.failure.kind)
        if (c.historyLoaded === false || missing) void loadFromServer(c.id)
      }

      return {
        owner: null,
        conversations: [],
        removed: NO_REMOVALS,
        activeId: null,

        openFor: (owner) => {
          if (get().owner === owner) return
          for (const controller of waiting.values()) controller.abort()
          waiting.clear()
          useStreamDrafts.setState({ drafts: {} })
          ownerKey = null // stops the reset below from being saved over anyone's chats
          set({ owner: null, conversations: [], removed: NO_REMOVALS, activeId: null })
          if (owner === 'guest') migrateLegacyChats()
          ownerKey = owner
          void useChatStore.persist.rehydrate()
          const remembered = safe(() => sessionStorage.getItem(activeKey(owner)), null)
          const activeId = get().conversations.some((c) => c.id === remembered) ? remembered : null
          set({ owner, activeId })
          if (env.chatServerHistory) void syncList(owner)
          refreshIfNeeded(activeId)
        },

        selectConversation: (id) => {
          set({ activeId: id })
          refreshIfNeeded(id)
        },

        newChat: () => set({ activeId: null }),

        send: (text) => {
          const content = text.trim()
          if (!content || !get().owner) return
          const { activeId, conversations } = get()
          const current = conversations.find((c) => c.id === activeId)
          if (current && (waiting.has(current.id) || current.waitingSince !== null || current.failure?.kind === 'lost')) {
            return
          }

          const now = Date.now()
          const pendingMessageId = env.chatCancel ? newId() : null
          const question = message('user', content, [], pendingMessageId)
          let id: string
          if (current) {
            id = current.id
            update(id, (c) => ({ messages: [...c.messages, question], updatedAt: now, pendingMessageId }))
          } else {
            id = newId()
            const conversation: Conversation = {
              id,
              sessionId: null,
              title: titleFrom(content),
              createdAt: now,
              updatedAt: now,
              messages: [question],
              waitingSince: null,
              failure: null,
              pendingMessageId,
            }
            set((state) => ({ conversations: [conversation, ...state.conversations], activeId: id }))
          }
          void ask(id, content)
        },

        retry: (id) => {
          const conversation = find(id)
          if (!conversation || waiting.has(id)) return
          if (conversation.historyLoaded === false) {
            void loadFromServer(id)
            return
          }
          const last = conversation.messages.at(-1)
          if (!conversation.failure || conversation.failure.kind === 'lost' || last?.role !== 'user') return

          const mayHaveAnswer = ['interrupted', 'stopped', 'timeout'].includes(conversation.failure.kind)
          if (env.chatServerHistory && mayHaveAnswer && conversation.sessionId) {
            // Avoid asking twice: if the server already answered while we weren't waiting, show that answer.
            // The check is tracked like a request, so Stop, Remove and other tabs treat it as work in progress.
            const controller = track(id)
            update(id, () => ({ waitingSince: Date.now(), failure: null }))
            void loadFromServer(id, controller.signal).then((answered) => {
              if (controller.signal.aborted || waiting.get(id) !== controller) return
              untrack(id, controller)
              if (answered) update(id, () => ({ waitingSince: null }))
              // The check itself recorded why the chat can't continue (gone from the server, or this
              // server needs sign-in): sending again would fail the same way, so don't.
              else if (find(id)?.failure) return
              // Not answered: the question is still the last message (history.ts never drops it), so send it.
              else void ask(id, find(id)?.messages.at(-1)?.content ?? last.content)
            })
            return
          }
          // With contract §4.5 the same client_message_id is sent again, so the server can recognise the repeat.
          void ask(id, last.content)
        },

        stop: (id) => {
          const conversation = find(id)
          if (!conversation || conversation.waitingSince === null) return
          waiting.get(id)?.abort()
          waiting.delete(id)
          fail(id, { kind: 'stopped', message: FAILURE_TEXT.stopped })

          const { sessionId, pendingMessageId } = conversation
          if (env.chatCancel && sessionId && pendingMessageId) {
            cancelMessage(sessionId, pendingMessageId).then(
              () => {
                if (find(id)?.failure?.kind === 'stopped') {
                  update(id, () => ({ failure: { kind: 'stopped', message: FAILURE_TEXT.stoppedOnServer } }))
                }
              },
              () => {
                // The server couldn't be asked to stop: the honest default message stays.
              },
            )
          }
        },

        remove: (id) => {
          const conversation = find(id)
          if (!conversation) return
          waiting.get(id)?.abort()
          waiting.delete(id)
          setDraft(id, null)
          set((state) => ({
            conversations: state.conversations.filter((c) => c.id !== id),
            removed: addRemoved(state.removed, conversation),
            activeId: state.activeId === id ? null : state.activeId,
          }))
        },
      }
    },
    {
      name: STORAGE_PREFIX,
      version: 1,
      storage: createJSONStorage(() => ownerStorage),
      // Chats are loaded only once the page knows whose they are (openFor).
      skipHydration: true,
      // Everything read back is checked; damaged conversations and messages are skipped (persistence.ts).
      merge: (saved, current) => {
        const restored = restoreSaved(saved, FAILURE_TEXT.interrupted)
        return restored ? { ...current, ...restored } : current
      },
      partialize: (state): SavedChats => ({
        conversations: state.conversations.map(forSaving),
        removed: state.removed,
      }),
    },
  ),
)

// When someone signs out (or their session ends), stop their requests and clear their chats from
// memory. Their saved copy stays in this browser under their own key (a team decision, see README).
useAuth.subscribe((auth, previous) => {
  if (auth.status !== 'signed-out' || previous.status === 'signed-out') return
  for (const controller of waiting.values()) controller.abort()
  waiting.clear()
  useStreamDrafts.setState({ drafts: {} })
  ownerKey = null
  useChatStore.setState({ owner: null, conversations: [], removed: NO_REMOVALS, activeId: null })
})

// Remember the open chat per tab, so two tabs can show different chats.
useChatStore.subscribe((state, previous) => {
  if (!state.owner || (state.activeId === previous.activeId && state.owner === previous.owner)) return
  const { owner, activeId } = state
  safe(() => sessionStorage.setItem(activeKey(owner), activeId ?? ''), undefined)
})

// Keep tabs in step: when another tab saves this person's chats, combine its save with this tab's
// chats (persistence.ts: mergeFromOtherTab). If this tab has chats the other tab didn't know about,
// it saves the combined list back so neither tab loses them.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (!ownerKey || event.key !== storageKey(ownerKey)) return
    const theirs =
      event.newValue === null
        ? { conversations: [], removed: NO_REMOVALS }
        : parseStored(event.newValue, FAILURE_TEXT.interrupted)
    if (!theirs) return
    const state = useChatStore.getState()
    const merged = mergeFromOtherTab(
      { conversations: state.conversations, removed: state.removed },
      theirs,
      new Set(waiting.keys()),
    )
    applyingRemote = !merged.needsSave
    try {
      useChatStore.setState({
        conversations: merged.conversations,
        removed: merged.removed,
        activeId: merged.conversations.some((c) => c.id === state.activeId) ? state.activeId : null,
      })
    } finally {
      applyingRemote = false
    }
  })
}
