import { env } from '@/lib/env'
import { HttpError, NetworkError } from '@/lib/errors'
import { CSRF_HEADER, http } from '@/lib/http'
import { isRecord, parseToolCalls } from './toolCalls'
import type { ChatMessage, ToolCall } from './types'

// Chat requests. In development Vite forwards /api/sessions… to the backend as /sessions… (vite.config.ts).
//
// EXISTING on the backend today (docs/api-contract.md §2):
//   POST /sessions                      createSession
//   POST /sessions/{id}/messages        sendMessage
//
// PROPOSED, waiting for backend approval (docs/backend-handoff.md). Each is used only when its
// VITE_CHAT_* setting is true, so today's app never calls them:
//   POST /sessions/{id}/messages/stream                     streamMessage   (§4.3, VITE_CHAT_STREAMING)
//   GET  /sessions, GET /sessions/{id}/messages             listSessions, getSessionMessages (§4.2, VITE_CHAT_SERVER_HISTORY)
//   POST /sessions/{id}/messages/{client_message_id}/cancel cancelMessage   (§4.5, VITE_CHAT_CANCEL)

/** How long to wait for an answer (or, when streaming, for the next piece of it). */
export const ANSWER_TIMEOUT_MS = 180_000

/** Thrown when the server answers 200 but not in the agreed shape. */
export class UnexpectedResponseError extends Error {
  constructor(message = 'The server sent an answer the app does not understand.') {
    super(message)
    this.name = 'UnexpectedResponseError'
  }
}

/** Thrown when a streaming answer stops arriving for longer than ANSWER_TIMEOUT_MS. */
export class StreamTimeoutError extends Error {
  constructor() {
    super('No answer within the time limit.')
    this.name = 'StreamTimeoutError'
  }
}

/** The request body. client_message_id is added only once the backend supports it (contract §4.5). */
function messageBody(message: string, clientMessageId: string | null) {
  return env.chatCancel && clientMessageId ? { message, client_message_id: clientMessageId } : { message }
}

/** POST /sessions — starts a conversation on the server and returns its id. */
export async function createSession(signal?: AbortSignal): Promise<string> {
  const { data } = await http.post<unknown>('/sessions', undefined, { signal })
  if (isRecord(data) && typeof data.session_id === 'string') return data.session_id
  throw new UnexpectedResponseError()
}

export interface Answer {
  answer: string
  /** Tools the backend reports for this answer. Always empty with today's backend. */
  toolCalls: ToolCall[]
}

function readAnswer(data: unknown): Answer {
  if (isRecord(data) && typeof data.answer === 'string') {
    return { answer: data.answer, toolCalls: parseToolCalls(data.tool_calls) }
  }
  throw new UnexpectedResponseError()
}

/**
 * POST /sessions/{id}/messages — sends one message and waits for Jarvis's whole answer.
 * Aborting the signal only stops this browser waiting; the server keeps working (no cancel endpoint yet).
 */
export async function sendMessage(
  sessionId: string,
  message: string,
  clientMessageId: string | null,
  signal?: AbortSignal,
): Promise<Answer> {
  const { data } = await http.post<unknown>(
    `/sessions/${encodeURIComponent(sessionId)}/messages`,
    messageBody(message, clientMessageId),
    { signal, timeout: ANSWER_TIMEOUT_MS },
  )
  return readAnswer(data)
}

// ---------------------------------------------------------------------------------------------
// PROPOSED §4.3 — streaming. Server-Sent Events over a POST, read with fetch (EventSource can't POST).

export interface StreamHandlers {
  /** A tool started (event tool_call.started). */
  onToolStarted: (raw: Record<string, unknown>) => void
  /** A tool finished (event tool_call.finished). */
  onToolFinished: (raw: Record<string, unknown>) => void
  /** The next piece of the answer (event answer.delta). */
  onDelta: (text: string) => void
}

/** Largest piece of a stream kept while waiting for the end of an event. A well-behaved server sends far less. */
export const MAX_EVENT_CHARS = 1_000_000

/**
 * One signal that aborts when any of the given signals does. Uses AbortSignal.any where the browser
 * has it (Chrome 116+, Firefox 124+, Safari 17.4+) and a small stand-in elsewhere.
 */
export function anySignal(signals: AbortSignal[]): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals)
  const controller = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      break
    }
    signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  }
  return controller.signal
}

/** Splits a Server-Sent Events text stream into { event, data } messages. */
async function* readEvents(body: ReadableStream<Uint8Array>, onActivity: () => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>
      try {
        chunk = await reader.read()
      } catch (error) {
        // The connection dropped mid-answer.
        if (error instanceof TypeError) throw new NetworkError(error)
        throw error
      }
      if (chunk.done) break
      onActivity()
      buffer += decoder.decode(chunk.value, { stream: true })
      if (buffer.length > MAX_EVENT_CHARS) throw new UnexpectedResponseError()

      let end: number
      while ((end = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '')
        let event = 'message'
        const data: string[] = []
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith(':')) continue // comment / keep-alive
          const colon = line.indexOf(':')
          const field = colon === -1 ? line : line.slice(0, colon)
          const content = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '')
          if (field === 'event') event = content
          else if (field === 'data') data.push(content)
        }
        if (data.length) yield { event, data: data.join('\n') }
      }
    }
  } finally {
    // Close the connection as soon as reading stops (after "done", an error, or Stop).
    reader.cancel().catch(() => undefined)
  }
}

/**
 * POST /sessions/{id}/messages/stream (PROPOSED, contract §4.3). Calls the handlers as events arrive
 * and returns the final answer from the `done` event. Only used when VITE_CHAT_STREAMING=true.
 */
export async function streamMessage(
  sessionId: string,
  message: string,
  clientMessageId: string | null,
  signal: AbortSignal,
  handlers: StreamHandlers,
): Promise<Answer> {
  // Gives up if nothing arrives for ANSWER_TIMEOUT_MS (the stream can be long, but must not go silent).
  const idle = new AbortController()
  let timer = window.setTimeout(() => idle.abort(), ANSWER_TIMEOUT_MS)
  const keepAlive = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => idle.abort(), ANSWER_TIMEOUT_MS)
  }
  const combined = anySignal([signal, idle.signal])

  try {
    let response: Response
    try {
      response = await fetch(`${env.apiBaseUrl}/sessions/${encodeURIComponent(sessionId)}/messages/stream`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', [CSRF_HEADER]: '1' },
        body: JSON.stringify(messageBody(message, clientMessageId)),
        signal: combined,
      })
    } catch (error) {
      // fetch() rejects with a TypeError only when no answer arrived at all (server down, no network).
      if (error instanceof TypeError) throw new NetworkError(error)
      throw error
    }
    if (!response.ok) {
      const text = await response.text()
      let data: unknown = text
      try {
        data = JSON.parse(text)
      } catch {
        // Plain-text error body.
      }
      throw new HttpError(response.status, data)
    }
    if (!response.body) throw new UnexpectedResponseError()

    for await (const { event, data } of readEvents(response.body, keepAlive)) {
      let payload: unknown
      try {
        payload = JSON.parse(data)
      } catch {
        continue // not JSON: ignore rather than guess
      }
      if (!isRecord(payload)) continue
      if (event === 'tool_call.started') handlers.onToolStarted(payload)
      else if (event === 'tool_call.finished') handlers.onToolFinished(payload)
      else if (event === 'answer.delta' && typeof payload.text === 'string') handlers.onDelta(payload.text)
      else if (event === 'done') return readAnswer(payload)
      else if (event === 'error') {
        throw new UnexpectedResponseError(
          typeof payload.message === 'string' && payload.message.trim()
            ? `Jarvis ran into a problem: ${payload.message.trim()}`
            : 'Jarvis ran into a problem while answering. Try again.',
        )
      }
    }
    throw new UnexpectedResponseError('The answer was cut off before it finished. Try again.')
  } catch (error) {
    if (idle.signal.aborted && !signal.aborted) throw new StreamTimeoutError()
    throw error
  } finally {
    window.clearTimeout(timer)
  }
}

// ---------------------------------------------------------------------------------------------
// PROPOSED §4.2 — conversations stored on the server. Only used when VITE_CHAT_SERVER_HISTORY=true.

export interface ServerSession {
  sessionId: string
  title: string | null
  createdAt: number
  updatedAt: number
}

function time(value: unknown): number {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN
  return Number.isNaN(ms) ? Date.now() : ms
}

/** GET /sessions — the signed-in person's conversations, newest first. */
export async function listSessions(): Promise<ServerSession[]> {
  const { data } = await http.get<unknown>('/sessions')
  if (!Array.isArray(data)) throw new UnexpectedResponseError()
  return data.filter(isRecord).flatMap((s) =>
    typeof s.session_id === 'string'
      ? [
          {
            sessionId: s.session_id,
            title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : null,
            createdAt: time(s.created_at),
            updatedAt: time(s.updated_at ?? s.created_at),
          },
        ]
      : [],
  )
}

/** GET /sessions/{id}/messages — the user messages and final answers of one conversation. */
export async function getSessionMessages(sessionId: string, signal?: AbortSignal): Promise<Omit<ChatMessage, 'id'>[]> {
  const { data } = await http.get<unknown>(`/sessions/${encodeURIComponent(sessionId)}/messages`, { signal })
  if (!Array.isArray(data)) throw new UnexpectedResponseError()
  return data.filter(isRecord).flatMap((m) =>
    (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string'
      ? [
          {
            role: m.role,
            content: m.content,
            createdAt: time(m.created_at),
            toolCalls: m.role === 'assistant' ? parseToolCalls(m.tool_calls) : [],
            ...(typeof m.client_message_id === 'string' && m.client_message_id
              ? { clientMessageId: m.client_message_id }
              : {}),
          },
        ]
      : [],
  )
}

// ---------------------------------------------------------------------------------------------
// PROPOSED §4.5 — cancel a running answer. Only used when VITE_CHAT_CANCEL=true.

/** POST /sessions/{id}/messages/{client_message_id}/cancel — asks the server to stop working on a message. */
export async function cancelMessage(sessionId: string, clientMessageId: string): Promise<void> {
  await http.post(
    `/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(clientMessageId)}/cancel`,
  )
}
