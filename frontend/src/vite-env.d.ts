/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_ENABLE_GOOGLE_AUTH?: string
  readonly VITE_ALLOWED_EMAIL_DOMAINS?: string
  readonly VITE_AUTH_BACKEND?: string
  readonly VITE_ENABLE_GUEST_ACCESS?: string
  readonly VITE_CHAT_STREAMING?: string
  readonly VITE_CHAT_SERVER_HISTORY?: string
  readonly VITE_CHAT_CANCEL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
