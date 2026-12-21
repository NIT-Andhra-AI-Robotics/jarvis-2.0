// Where to go after signing in: back to the page that asked for sign-in, or the chat.

/** Location state set by RequireAccess when it sends someone to the login page. */
export interface SignInState {
  /** The address the person tried to open, e.g. "/chat". */
  from?: string
}

/**
 * Only plain addresses inside this app are allowed: one leading slash not followed by another slash or
 * a backslash (browsers treat both as "another site"), no backslash anywhere, no spaces or control
 * characters, and at most 512 characters. Anything else goes to the chat.
 */
const SAFE_PATH = /^\/(?![/\\])[^\\\s]*$/

const hasControlCharacter = (text: string) =>
  [...text].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)

export function pathAfterSignIn(state: unknown): string {
  const from = typeof state === 'object' && state !== null ? (state as SignInState).from : undefined
  if (typeof from !== 'string' || from.length > 512 || !SAFE_PATH.test(from) || hasControlCharacter(from)) {
    return '/chat'
  }
  const path = from.split(/[?#]/)[0]
  return path === '/login' || path === '/signup' ? '/chat' : from
}
