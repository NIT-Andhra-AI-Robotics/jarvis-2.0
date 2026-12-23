// Data shapes for the chat. The backend's own shapes are in docs/api-contract.md.

/** What the backend says happened to one tool call. */
export type ToolCallStatus = 'running' | 'completed' | 'failed'

/** A web page a tool used, e.g. one web search result. Only http(s) links are kept. */
export interface ToolSource {
  title: string
  url: string
}

/**
 * One tool the agent ran (web search, a document question, a sum…), exactly as the backend reported it.
 * Today's backend does not report tool calls, so this only appears once it does (contract §4.1).
 */
export interface ToolCall {
  /** Key for the list. The backend's id when it sent one, otherwise the call's position. */
  key: string
  /** Tool name as the backend sent it, e.g. "web_search". */
  name: string
  /** The input the model gave the tool. Undefined when the backend did not send it. */
  arguments?: Record<string, unknown>
  status: ToolCallStatus
  summary?: string
  sources: ToolSource[]
  error?: string
  durationMs?: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  /** Plain text for user messages, Markdown for Jarvis's answers. */
  content: string
  /** When the message was added in this browser (milliseconds since 1970). */
  createdAt: number
  /** Tools the backend reported for this answer. Empty when it reported none. */
  toolCalls: ToolCall[]
  /**
   * The id the browser gave a question (contract §4.5), when known. Lets an answer stored on the
   * server be matched to the right question.
   */
  clientMessageId?: string
}

/** Why the last message did not get an answer. */
export type FailureKind =
  | 'error' // the server answered with an error, or could not be reached
  | 'timeout' // no answer within the time limit
  | 'stopped' // the person pressed Stop
  | 'interrupted' // the page was closed or reloaded while waiting
  | 'lost' // the server no longer has this conversation (404)

export interface Failure {
  kind: FailureKind
  /** Plain-English explanation shown under the message. */
  message: string
}

/** A conversation kept in this browser. */
export interface Conversation {
  /** Local id, used only in this browser. */
  id: string
  /** The backend's session id, once the first message has created one. */
  sessionId: string | null
  title: string
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
  /** Set while waiting for Jarvis's answer: when the wait started. */
  waitingSince: number | null
  /** Set when the last message did not get an answer. */
  failure: Failure | null
  /**
   * Id the browser gave the unanswered message (only with contract §4.5). Sent again on Retry so the
   * server can recognise a repeat instead of answering twice, and used to cancel it.
   */
  pendingMessageId?: string | null
  /** false for a chat listed by the server whose messages haven't been loaded yet (contract §4.2). */
  historyLoaded?: boolean
}

/** What has arrived so far of a streaming answer. */
export interface StreamDraft {
  text: string
  toolCalls: ToolCall[]
}
