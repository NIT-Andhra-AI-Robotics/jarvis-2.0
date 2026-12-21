// Every setting the app reads lives here, so the rest of the code never touches import.meta.env.

/** The raw settings this file reads (a subset of import.meta.env). */
export interface RawEnv {
  DEV?: boolean
  VITE_API_BASE_URL?: string
  VITE_ENABLE_GOOGLE_AUTH?: string
  VITE_ALLOWED_EMAIL_DOMAINS?: string
  VITE_AUTH_BACKEND?: string
  VITE_ENABLE_GUEST_ACCESS?: string
  VITE_CHAT_STREAMING?: string
  VITE_CHAT_SERVER_HISTORY?: string
  VITE_CHAT_CANCEL?: string
}

/** "true" → true, "false" → false, anything else (missing, typo) → the default. */
function flag(value: string | undefined, fallback: boolean): boolean {
  const v = value?.trim().toLowerCase()
  return v === 'true' ? true : v === 'false' ? false : fallback
}

/** Builds the settings from raw values. Exported so the defaults can be tested. */
export function readEnv(raw: RawEnv) {
  return {
    /** Base path or URL for API requests. */
    apiBaseUrl: (raw.VITE_API_BASE_URL || '/api').replace(/\/+$/, ''),
    /** Show "Continue with Google" — only once the backend supports it. */
    googleAuthEnabled: flag(raw.VITE_ENABLE_GOOGLE_AUTH, false),
    /** Email domains allowed to sign up. Empty list = any domain. */
    allowedEmailDomains: (raw.VITE_ALLOWED_EMAIL_DOMAINS || '')
      .split(',')
      .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean),

    /**
     * Show "Continue without signing in" (demo access to the chat).
     * Default: ON in development (npm run dev), OFF in production builds, so a production deployment
     * never offers guest access by accident. A demo deployment sets VITE_ENABLE_GUEST_ACCESS=true.
     */
    guestAccess: flag(raw.VITE_ENABLE_GUEST_ACCESS, raw.DEV === true),

    // ---- Backend capabilities. Each one stays false until the backend really supports it
    // ---- (see docs/api-contract.md and docs/backend-handoff.md). Turning one on early only causes errors.

    /** The backend has the sign-in endpoints of contract §4.4 (incl. GET /auth/me and POST /auth/logout). */
    authBackend: flag(raw.VITE_AUTH_BACKEND, false),
    /** The backend streams answers and tool activity (contract §4.3). */
    chatStreaming: flag(raw.VITE_CHAT_STREAMING, false),
    /** The backend can list conversations and return their messages (contract §4.2). */
    chatServerHistory: flag(raw.VITE_CHAT_SERVER_HISTORY, false),
    /** The backend accepts client_message_id and can cancel a running answer (contract §4.5). */
    chatCancel: flag(raw.VITE_CHAT_CANCEL, false),
  } as const
}

export const env = readEnv(import.meta.env)
