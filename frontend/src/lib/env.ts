// Every setting the app reads lives here, so the rest of the code never touches import.meta.env.

const raw = import.meta.env

export const env = {
  /** Base path or URL for API requests. */
  apiBaseUrl: (raw.VITE_API_BASE_URL || '/api').replace(/\/+$/, ''),
  /** Show "Continue with Google" — only once the backend supports it. */
  googleAuthEnabled: raw.VITE_ENABLE_GOOGLE_AUTH === 'true',
  /** Email domains allowed to sign up. Empty list = any domain. */
  allowedEmailDomains: (raw.VITE_ALLOWED_EMAIL_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean),
} as const
