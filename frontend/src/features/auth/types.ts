// Data shapes for sign-in and sign-up. They match the proposed backend contract
// (docs/api-contract.md §4.4) and must change together with it.

export interface User {
  id: string
  name: string
  email: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface SignupRequest {
  name: string
  email: string
  password: string
}

/** Backend reply to login, signup and GET /auth/me. The session itself travels in an httpOnly cookie. */
export interface AuthResponse {
  user: User
}
