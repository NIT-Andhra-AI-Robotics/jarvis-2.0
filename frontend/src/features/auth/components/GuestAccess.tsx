import { useLocation, useNavigate } from 'react-router'
import { env } from '@/lib/env'
import { pathAfterSignIn } from '../redirect'
import { useAuth } from '../session'

/**
 * "Continue without signing in": demo access to the chat while real sign-in isn't available.
 * Guests are never treated as signed in; the chat labels them as guests and keeps their chats
 * in this browser only. Turn it off with VITE_ENABLE_GUEST_ACCESS=false once sign-in is live.
 */
export function GuestAccess() {
  const continueAsGuest = useAuth((s) => s.continueAsGuest)
  const navigate = useNavigate()
  const location = useLocation()

  if (!env.guestAccess) return null

  return (
    <section aria-labelledby="guest-title" className="mt-8 border-t border-line pt-6">
      <h2 id="guest-title" className="text-[14px] font-medium text-ink">
        Just trying Jarvis?
      </h2>
      <p className="mt-1 text-[13.5px] leading-snug text-muted">
        Use the chat as a guest. You won't be signed in, and your chats are saved only in this browser.
      </p>
      <button
        type="button"
        onClick={() => {
          continueAsGuest()
          void navigate(pathAfterSignIn(location.state), { replace: true })
        }}
        className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-line text-[15px] font-medium text-ink transition-colors hover:border-muted hover:bg-panel"
      >
        Continue without signing in
      </button>
    </section>
  )
}
