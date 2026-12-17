import { env } from '@/lib/env'

// Quick checks in the browser so people get instant feedback.
// The backend must repeat every check — browser checks can be skipped by anyone.

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128
const NAME_MAX = 80
// Simple shape check: something@something.something, no spaces.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function validateName(name: string): string | undefined {
  const value = name.trim()
  if (!value) return 'Enter your name.'
  if (value.length < 2) return 'Name must be at least 2 characters.'
  if (value.length > NAME_MAX) return `Name must be at most ${NAME_MAX} characters.`
}

export function validateEmail(email: string, { checkDomain = false } = {}): string | undefined {
  const value = email.trim().toLowerCase()
  if (!value) return 'Enter your email.'
  if (!EMAIL_PATTERN.test(value)) return 'Enter a valid email, like name@example.com.'

  const domains = env.allowedEmailDomains
  if (checkDomain && domains.length > 0) {
    const domain = value.split('@')[1]
    const allowed = domains.some((d) => domain === d || domain.endsWith(`.${d}`))
    if (!allowed) return `Use your college email (${domains.map((d) => `@${d}`).join(' or ')}).`
  }
}

/** Login only checks the password is filled in; strength rules apply at signup. */
export function validateLoginPassword(password: string): string | undefined {
  if (!password) return 'Enter your password.'
}

export function validateNewPassword(password: string): string | undefined {
  if (!password) return 'Create a password.'
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`
  if (password.length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters.`
}
