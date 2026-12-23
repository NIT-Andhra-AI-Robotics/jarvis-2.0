import { create } from 'zustand'
import { env } from '@/lib/env'
import { toFriendlyError } from '@/lib/errors'
import { getCurrentUser, logout } from './api'
import type { User } from './types'

// Who is using the app right now. The real session is an httpOnly cookie set by the backend
// (docs/api-contract.md §4.4); the browser never stores a token or password.
//
//   checking   – asking the backend (GET /auth/me) whether the cookie is still valid
//   signed-in  – the backend confirmed a user
//   guest      – the person chose "Continue without signing in" (demo access; NOT authenticated)
//   signed-out – neither
//
// Until the backend has sign-in (VITE_AUTH_BACKEND=false), the session check is skipped:
// nobody can be signed in, and guest access is the only way into the chat.

export type AuthStatus = 'checking' | 'signed-in' | 'guest' | 'signed-out'

/** localStorage marker for guest mode, so it survives a reload and is shared by tabs. */
const GUEST_KEY = 'jarvis-guest'
/** Written on every sign-in, sign-out and guest change, so other open tabs check again. */
const CHANGED_KEY = 'jarvis-auth-changed'

function readGuest(): boolean {
  try {
    return env.guestAccess && localStorage.getItem(GUEST_KEY) === '1'
  } catch {
    return false
  }
}

function writeGuest(on: boolean) {
  try {
    if (on) localStorage.setItem(GUEST_KEY, '1')
    else localStorage.removeItem(GUEST_KEY)
  } catch {
    // Storage unavailable: guest mode lasts until the page is closed.
  }
}

function tellOtherTabs() {
  try {
    localStorage.setItem(CHANGED_KEY, String(Date.now()))
  } catch {
    // Other tabs will notice on their next check.
  }
}

interface AuthState {
  status: AuthStatus
  user: User | null
  /** Why the last session check failed (e.g. server unreachable). null when it worked. */
  checkError: string | null
  /** Set when the backend said the session ended (401) while using the app. Shown on the login page. */
  expired: boolean

  /** Asks the backend who is signed in. Does nothing while VITE_AUTH_BACKEND is false. */
  check: () => Promise<void>
  /** After a successful login or signup: the backend returned this user and set the cookie. */
  signedIn: (user: User) => void
  /** "Continue without signing in". Not authentication: guests are never treated as signed in. */
  continueAsGuest: () => void
  /** Signs out (signed-in users: POST /auth/logout) or leaves guest mode. Throws a friendly message on failure. */
  signOut: () => Promise<void>
  /** The backend answered 401 to a request: the session is over. */
  sessionExpired: () => void
}

const initialStatus: AuthStatus = env.authBackend ? 'checking' : readGuest() ? 'guest' : 'signed-out'

/**
 * Number of the latest session check. Checks can overlap (page load, then another tab signs in);
 * only the latest one's answer is used, so an older, slower answer can't overwrite a newer one.
 */
let latestCheck = 0

export const useAuth = create<AuthState>()((set, get) => ({
  status: initialStatus,
  user: null,
  checkError: null,
  expired: false,

  check: async () => {
    if (!env.authBackend) {
      set({ status: readGuest() ? 'guest' : 'signed-out', user: null })
      return
    }
    const thisCheck = ++latestCheck
    const wasSignedIn = get().status === 'signed-in'
    // The status stays as it is while checking again (only the first check at page load shows
    // "Checking your sign-in…"). Switching a guest to "checking" would close the chat page for a
    // moment and lose any text typed but not yet sent.
    try {
      const user = await getCurrentUser()
      if (thisCheck !== latestCheck) return
      if (user) {
        writeGuest(false)
        set({ status: 'signed-in', user, checkError: null })
      } else {
        set({ status: readGuest() ? 'guest' : 'signed-out', user: null, checkError: null })
      }
    } catch (error) {
      if (thisCheck !== latestCheck) return
      const checkError = toFriendlyError(error).message
      // The check itself failed (server down, network blip…) — it did NOT say the session ended.
      // Someone already signed in stays signed in: the backend still checks the cookie on every request,
      // and a 401 there ends the session. Nobody else is treated as signed in.
      if (wasSignedIn) set({ checkError })
      else set({ status: readGuest() ? 'guest' : 'signed-out', user: null, checkError })
    }
  },

  signedIn: (user) => {
    latestCheck++ // an older check still running must not undo this sign-in
    writeGuest(false)
    set({ status: 'signed-in', user, checkError: null, expired: false })
    tellOtherTabs()
  },

  continueAsGuest: () => {
    if (!env.guestAccess) return
    writeGuest(true)
    set({ status: 'guest', user: null, expired: false })
    tellOtherTabs()
  },

  signOut: async () => {
    if (get().status === 'signed-in') {
      try {
        await logout()
      } catch (error) {
        const friendly = toFriendlyError(error)
        // 401 means the server already considers this session over; anything else, the cookie may still be valid.
        if (friendly.status !== 401) throw new Error(`Couldn't sign out. ${friendly.message}`)
      }
    }
    latestCheck++
    writeGuest(false)
    set({ status: 'signed-out', user: null, expired: false })
    tellOtherTabs()
  },

  sessionExpired: () => {
    if (get().status !== 'signed-in') return
    latestCheck++
    set({ status: 'signed-out', user: null, expired: true })
    tellOtherTabs()
  },
}))

let started = false

/** Called once when the app starts: checks the session and follows changes made in other tabs. */
export function startSession() {
  if (started) return
  started = true
  void useAuth.getState().check()
  window.addEventListener('storage', (event) => {
    if (event.key === CHANGED_KEY || event.key === GUEST_KEY) void useAuth.getState().check()
  })
}
