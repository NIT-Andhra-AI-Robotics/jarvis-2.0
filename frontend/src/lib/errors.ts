import { isAxiosError } from 'axios'

/** One problem in a FastAPI validation error (422), e.g. an empty chat message. */
interface FastApiIssue {
  /** Where the problem is, e.g. ["body", "message"]. */
  loc?: unknown[]
  /** What is wrong, e.g. "String should have at least 1 character". */
  msg?: unknown
}

/** Error bodies the frontend understands (see docs/api-contract.md, section 5). */
export interface ApiErrorBody {
  /** Style asked of the backend in Stage 1. */
  error?: {
    code?: string
    message?: string
    /** Problems with specific form fields, e.g. { email: "Already registered" } */
    fields?: Record<string, string>
  }
  /**
   * FastAPI's default style, which the chat backend uses today: a short sentence
   * (e.g. "Session not found") or, for invalid requests (422), a list of problems.
   */
  detail?: string | FastApiIssue[]
}

export interface FriendlyError {
  message: string
  fields: Record<string, string>
  /** HTTP status when the server answered, so a screen can react to a specific case (e.g. 404). */
  status?: number
  /**
   * The server's own short explanation, when it sent one. Kept for screens that need it,
   * but never shown as the message: FastAPI defaults such as "Not Found" are not written for people.
   */
  detail?: string
}

/**
 * An HTTP error from a request made without Axios (the streaming chat uses fetch).
 * toFriendlyError reads it exactly like an Axios error response.
 */
export class HttpError extends Error {
  readonly status: number
  readonly data: unknown

  constructor(status: number, data: unknown) {
    super(`The server answered ${status}.`)
    this.name = 'HttpError'
    this.status = status
    this.data = data
  }
}

/**
 * The request got no answer at all (server down, no network). fetch() reports this as a plain
 * TypeError, which is wrapped in this class at the call site so real code bugs aren't mistaken for it.
 */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super('No answer from the server.', { cause })
    this.name = 'NetworkError'
  }
}

/** Messages to use for specific HTTP status codes on a given screen. */
export type StatusMessages = Partial<Record<number, string>>

const UNREACHABLE = "Can't reach the Jarvis server. Check that the backend is running, then try again."
const OFFLINE = "You're offline. Check your internet connection, then try again."

const GATEWAY_STATUSES = new Set([502, 503, 504])

const DEFAULTS: StatusMessages = {
  400: 'Some details are not valid. Check the form and try again.',
  401: 'Your session has ended. Sign in again.',
  403: 'You do not have access to this.',
  404: 'The server does not support this yet.',
  422: 'Some details are not valid. Check the form and try again.',
  429: 'Too many attempts. Wait a minute, then try again.',
}

/** Turns any thrown error into a plain-English message plus per-field messages. */
export function toFriendlyError(error: unknown, overrides: StatusMessages = {}): FriendlyError {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false

  if (error instanceof NetworkError) {
    return { message: offline ? OFFLINE : UNREACHABLE, fields: {} }
  }

  let response: { status: number; data: unknown } | undefined
  if (error instanceof HttpError) {
    response = { status: error.status, data: error.data }
  } else if (isAxiosError(error)) {
    response = error.response
    if (!response) {
      const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
      return {
        message: timedOut ? 'The server took too long to answer. Try again.' : offline ? OFFLINE : UNREACHABLE,
        fields: {},
      }
    }
  } else {
    return { message: 'Something went wrong. Try again.', fields: {} }
  }

  const { status } = response
  // A gateway/proxy (Vite in development, a web server in production) answering that the backend behind it is down.
  if (GATEWAY_STATUSES.has(status)) {
    return {
      message: status === 504 ? 'The server took too long to answer. Try again.' : UNREACHABLE,
      fields: {},
      status,
    }
  }

  // The body may be anything (a 500 often arrives as plain text), so read it defensively.
  const data =
    typeof response.data === 'object' && response.data !== null ? (response.data as ApiErrorBody) : undefined

  const message =
    overrides[status] ??
    data?.error?.message ??
    DEFAULTS[status] ??
    (status >= 500
      ? 'The server ran into a problem. Try again in a moment.'
      : 'Something went wrong. Try again.')

  const detail = typeof data?.detail === 'string' ? data.detail : undefined

  return { message, fields: data?.error?.fields ?? fieldsFromFastApi(data?.detail), status, detail }
}

/**
 * Reads FastAPI's 422 list into per-field messages:
 * { loc: ["body", "message"], msg: "..." } becomes { message: "..." }. The first problem per field wins.
 */
function fieldsFromFastApi(detail: ApiErrorBody['detail']): Record<string, string> {
  const fields: Record<string, string> = {}
  if (!Array.isArray(detail)) return fields

  for (const issue of detail) {
    if (typeof issue !== 'object' || issue === null) continue
    const field = Array.isArray(issue.loc) ? issue.loc.at(-1) : undefined
    if (typeof field !== 'string' || field === 'body' || typeof issue.msg !== 'string') continue
    if (!Object.hasOwn(fields, field)) fields[field] = issue.msg
  }
  return fields
}
