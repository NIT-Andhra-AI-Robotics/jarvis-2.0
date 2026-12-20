import { env } from '@/lib/env'
import { http } from '@/lib/http'
import type { AuthResponse, LoginRequest, SignupRequest } from './types'

// Real requests to the backend's auth endpoints (proposed in docs/api-contract.md).
// Until the backend exists these fail, and the forms show "Can't reach the Jarvis server".

export async function login(body: LoginRequest): Promise<AuthResponse> {
  const { data } = await http.post<AuthResponse>('/auth/login', body)
  return data
}

export async function signup(body: SignupRequest): Promise<AuthResponse> {
  const { data } = await http.post<AuthResponse>('/auth/signup', body)
  return data
}

/** Google sign-in is a full-page redirect to the backend, which hands over to Google. */
export function googleSignInUrl(): string {
  return `${env.apiBaseUrl}/auth/google`
}
