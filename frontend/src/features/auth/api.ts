import { isAxiosError } from 'axios'
import { env } from '@/lib/env'
import { http } from '@/lib/http'
import type { LoginRequest, SignupRequest, User } from './types'

// Requests to the backend's sign-in endpoints. They are PROPOSED in docs/api-contract.md §4.4 and
// do not exist on the backend yet: until they do, login and signup fail with an honest error
// ("Can't reach the Jarvis server" when the backend is off, "The server does not support this yet"
// when it is running), and the session check is switched off (VITE_AUTH_BACKEND=false).

/** Thrown when the backend answers 200 but without the agreed { user } shape. */
export class UnexpectedAuthResponseError extends Error {
  constructor() {
    super('The server sent an answer the app does not understand.')
    this.name = 'UnexpectedAuthResponseError'
  }
}

/** Reads { user: { id, name, email } } from a backend answer. Anything else is rejected, never guessed. */
function readUser(data: unknown): User {
  if (typeof data === 'object' && data !== null && 'user' in data) {
    const user = data.user
    if (
      typeof user === 'object' &&
      user !== null &&
      'id' in user &&
      'name' in user &&
      'email' in user &&
      (typeof user.id === 'string' || typeof user.id === 'number') &&
      typeof user.name === 'string' &&
      typeof user.email === 'string'
    ) {
      return { id: String(user.id), name: user.name, email: user.email }
    }
  }
  throw new UnexpectedAuthResponseError()
}

/** POST /auth/login — the backend checks the password and sets the session cookie. */
export async function login(body: LoginRequest): Promise<User> {
  const { data } = await http.post<unknown>('/auth/login', body)
  return readUser(data)
}

/** POST /auth/signup — creates the account and signs in (sets the session cookie). */
export async function signup(body: SignupRequest): Promise<User> {
  const { data } = await http.post<unknown>('/auth/signup', body)
  return readUser(data)
}

/** GET /auth/me — who the session cookie belongs to. null when nobody is signed in (401). */
export async function getCurrentUser(): Promise<User | null> {
  try {
    const { data } = await http.get<unknown>('/auth/me')
    return readUser(data)
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 401) return null
    throw error
  }
}

/** POST /auth/logout — the backend ends the session and clears the cookie. */
export async function logout(): Promise<void> {
  await http.post('/auth/logout')
}

/** Google sign-in is a full-page redirect to the backend, which hands over to Google. */
export function googleSignInUrl(): string {
  return `${env.apiBaseUrl}/auth/google`
}
