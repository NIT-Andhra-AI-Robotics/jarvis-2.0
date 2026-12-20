import { env } from '@/lib/env'
import { googleSignInUrl } from '../api'

/** "Continue with Google" — rendered only when VITE_ENABLE_GOOGLE_AUTH=true. */
export function GoogleButton() {
  if (!env.googleAuthEnabled) return null

  return (
    <>
      <div className="my-6 flex items-center gap-3 text-[13px] text-muted" role="separator">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
      <a
        href={googleSignInUrl()}
        className="inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-line px-4 text-[15px] font-medium text-ink transition-colors hover:border-muted hover:bg-panel"
      >
        Continue with Google
      </a>
    </>
  )
}
