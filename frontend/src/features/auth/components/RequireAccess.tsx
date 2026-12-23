import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { JarvisMark } from '@/components/ui/Logo'
import type { SignInState } from '../redirect'
import { useAuth } from '../session'

/**
 * Lets signed-in people and guests through to the page. Anyone else goes to the login page, which
 * brings them back here after signing in. While the session is being checked, a short status shows.
 */
export function RequireAccess({ children }: { children: ReactNode }) {
  const status = useAuth((s) => s.status)
  const location = useLocation()

  if (status === 'checking') {
    return (
      <main className="grid min-h-dvh place-items-center px-6">
        <title>Checking your sign-in – Jarvis</title>
        <div className="flex flex-col items-center gap-4 text-center" role="status">
          <JarvisMark size={44} animated />
          <p className="text-muted">Checking your sign-in…</p>
        </div>
      </main>
    )
  }

  if (status === 'signed-out') {
    const state: SignInState = { from: `${location.pathname}${location.search}` }
    return <Navigate to="/login" replace state={state} />
  }

  return children
}
