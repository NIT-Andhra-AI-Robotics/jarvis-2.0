// Sign-in state with the proposed sign-in backend switched on (VITE_AUTH_BACKEND=true).
// The backend calls are test doubles; nothing here claims the real backend has these endpoints.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { User } from './types'

const auth = vi.hoisted(() => ({
  me: vi.fn<() => Promise<User | null>>(),
  logout: vi.fn<() => Promise<void>>(),
}))

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  getCurrentUser: auth.me,
  logout: auth.logout,
}))

const ASHA: User = { id: 'u1', name: 'Asha', email: 'asha@x.edu' }
const RAVI: User = { id: 'u2', name: 'Ravi', email: 'ravi@x.edu' }

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function loadSession(envs: Record<string, string>) {
  for (const [k, v] of Object.entries(envs)) vi.stubEnv(k, v)
  vi.resetModules()
  return import('./session')
}

describe('session (sign-in state)', () => {
  beforeEach(() => {
    localStorage.clear()
    auth.me.mockReset()
    auth.logout.mockReset()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('an older, slower session check cannot overwrite a newer one', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    const slow = deferred<User | null>()
    const fast = deferred<User | null>()
    auth.me.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise)
    const first = useAuth.getState().check()
    const second = useAuth.getState().check()
    fast.resolve(RAVI)
    await second
    slow.resolve(null) // the stale answer arrives last
    await first
    expect(useAuth.getState()).toMatchObject({ status: 'signed-in', user: RAVI })
  })

  it('checking again (e.g. another tab changed sign-in) keeps a guest a guest while it runs', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true', VITE_ENABLE_GUEST_ACCESS: 'true' })
    useAuth.getState().continueAsGuest()
    const pending = deferred<User | null>()
    auth.me.mockReturnValueOnce(pending.promise)
    const statuses: string[] = []
    const unsubscribe = useAuth.subscribe((s) => statuses.push(s.status))
    const running = useAuth.getState().check()
    expect(useAuth.getState().status).toBe('guest') // the chat page stays open (unsent text is kept)
    pending.resolve(null)
    await running
    unsubscribe()
    expect(useAuth.getState().status).toBe('guest')
    expect(statuses).not.toContain('checking')
  })

  it('a failed check (network blip) does not sign out someone already signed in', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    useAuth.getState().signedIn(ASHA)
    auth.me.mockRejectedValueOnce(new Error('network'))
    await useAuth.getState().check()
    expect(useAuth.getState().status).toBe('signed-in')
    expect(useAuth.getState().checkError).toBeTruthy()
  })

  it('a failed first check leaves nobody signed in', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    auth.me.mockRejectedValueOnce(new Error('network'))
    await useAuth.getState().check()
    expect(useAuth.getState()).toMatchObject({ status: 'signed-out', user: null })
  })

  it('a 401 from the check (no session) means signed out', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    auth.me.mockResolvedValueOnce(null)
    await useAuth.getState().check()
    expect(useAuth.getState().status).toBe('signed-out')
  })

  it('a check still running cannot undo a sign-in that happened meanwhile', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    const pending = deferred<User | null>()
    auth.me.mockReturnValueOnce(pending.promise)
    const check = useAuth.getState().check()
    useAuth.getState().signedIn(ASHA)
    pending.resolve(null)
    await check
    expect(useAuth.getState()).toMatchObject({ status: 'signed-in', user: ASHA })
  })

  it('a failed sign-out keeps the person signed in and says so', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    useAuth.getState().signedIn(ASHA)
    auth.logout.mockRejectedValueOnce(new Error('boom'))
    await expect(useAuth.getState().signOut()).rejects.toThrow(/Couldn't sign out/)
    expect(useAuth.getState().status).toBe('signed-in')
  })

  it('session expiry signs out and marks it as expired', async () => {
    const { useAuth } = await loadSession({ VITE_AUTH_BACKEND: 'true' })
    useAuth.getState().signedIn(ASHA)
    useAuth.getState().sessionExpired()
    expect(useAuth.getState()).toMatchObject({ status: 'signed-out', expired: true, user: null })
  })
})

describe('guest access', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllEnvs())

  it('is not available when switched off: the button does nothing and an old guest marker is ignored', async () => {
    localStorage.setItem('jarvis-guest', '1')
    const { useAuth } = await loadSession({ VITE_ENABLE_GUEST_ACCESS: 'false' })
    expect(useAuth.getState().status).toBe('signed-out')
    useAuth.getState().continueAsGuest()
    expect(useAuth.getState().status).toBe('signed-out')
  })

  it('when switched on, a guest is never treated as signed in', async () => {
    const { useAuth } = await loadSession({ VITE_ENABLE_GUEST_ACCESS: 'true' })
    useAuth.getState().continueAsGuest()
    expect(useAuth.getState()).toMatchObject({ status: 'guest', user: null })
    expect(localStorage.getItem('jarvis-guest')).toBe('1')
    await useAuth.getState().signOut()
    expect(useAuth.getState().status).toBe('signed-out')
    expect(localStorage.getItem('jarvis-guest')).toBeNull()
  })

  it('signing in replaces guest mode', async () => {
    const { useAuth } = await loadSession({ VITE_ENABLE_GUEST_ACCESS: 'true' })
    useAuth.getState().continueAsGuest()
    useAuth.getState().signedIn(ASHA)
    expect(useAuth.getState().status).toBe('signed-in')
    expect(localStorage.getItem('jarvis-guest')).toBeNull()
  })
})
