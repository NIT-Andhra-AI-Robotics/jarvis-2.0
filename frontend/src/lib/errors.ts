import { isAxiosError } from 'axios'

/** Error body the backend is asked to return (see docs/api-contract.md). */
export interface ApiErrorBody {
  error?: {
    code?: string
    message?: string
    /** Problems with specific form fields, e.g. { email: "Already registered" } */
    fields?: Record<string, string>
  }
}

export interface FriendlyError {
  message: string
  fields: Record<string, string>
}

/** Messages to use for specific HTTP status codes on a given screen. */
export type StatusMessages = Partial<Record<number, string>>

const UNREACHABLE = "Can't reach the Jarvis server. Check that the backend is running, then try again."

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
  if (!isAxiosError<ApiErrorBody>(error)) {
    return { message: 'Something went wrong. Try again.', fields: {} }
  }

  const response = error.response
  // No response at all, or a gateway/proxy (Vite in development, a web server in production)
  // answering that the backend behind it is down.
  if (!response || GATEWAY_STATUSES.has(response.status)) {
    const timedOut = error.code === 'ECONNABORTED' || response?.status === 504
    return {
      message: timedOut ? 'The server took too long to answer. Try again.' : UNREACHABLE,
      fields: {},
    }
  }

  const { status, data } = response
  const message =
    overrides[status] ??
    data?.error?.message ??
    DEFAULTS[status] ??
    (status >= 500
      ? 'The server ran into a problem. Try again in a moment.'
      : 'Something went wrong. Try again.')

  return { message, fields: data?.error?.fields ?? {} }
}
