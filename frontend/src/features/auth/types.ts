// Data shapes for sign-in and sign-up. They match the proposed backend contract
// (docs/api-contract.md, added in the next stage) and must change together with it.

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

/** Backend reply to a successful login or signup. The session itself travels in an httpOnly cookie. */
export interface AuthResponse {
  user: User
}
