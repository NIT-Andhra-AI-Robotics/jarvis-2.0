import { useState } from 'react'
import { useNavigate } from 'react-router'
import { LogIn, LogOut, UserRound } from 'lucide-react'
import { useAuth } from '../session'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase() || '?'
}

/** Who is using the chat, at the bottom of the sidebar: the signed-in person with Sign out, or a guest label. */
export function AccountPanel() {
  const status = useAuth((s) => s.status)
  const user = useAuth((s) => s.user)
  const signOut = useAuth((s) => s.signOut)
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function handleSignOut() {
    setBusy(true)
    setError(undefined)
    try {
      await signOut()
      await navigate('/login', { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't sign out. Try again.")
    } finally {
      setBusy(false)
    }
  }

  if (status === 'signed-in' && user) {
    return (
      <div className="border-t border-line p-3" data-testid="account-panel">
        <div className="flex items-center gap-2.5 px-1">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-full bg-arc/15 text-[13px] font-semibold text-arc"
            aria-hidden="true"
          >
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium text-ink">{user.name}</p>
            <p className="truncate text-[12.5px] text-muted">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={busy}
            aria-busy={busy}
            className="grid size-10 shrink-0 place-items-center rounded-[8px] text-muted transition-colors hover:bg-hull hover:text-ink disabled:opacity-60"
          >
            <LogOut className="size-4" aria-hidden="true" />
            <span className="sr-only">{busy ? 'Signing out…' : 'Sign out'}</span>
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 px-1 text-[13px] leading-snug text-danger">
            {error}
          </p>
        )}
      </div>
    )
  }

  // Guest: clearly not signed in.
  return (
    <div className="border-t border-line p-3" data-testid="account-panel">
      <div className="flex items-center gap-2.5 px-1">
        <span className="grid size-9 shrink-0 place-items-center rounded-full border border-dashed border-line text-muted">
          <UserRound className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium text-ink">Guest</p>
          <p className="text-[12.5px] text-muted">Not signed in</p>
        </div>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-line px-2.5 text-[13px] font-medium transition-colors hover:border-muted hover:bg-hull"
        >
          <LogIn className="size-4" aria-hidden="true" />
          Sign in
        </button>
      </div>
    </div>
  )
}
