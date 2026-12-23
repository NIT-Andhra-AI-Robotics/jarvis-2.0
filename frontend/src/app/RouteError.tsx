import { useEffect } from 'react'
import { Link, useRouteError } from 'react-router'
import { JarvisMark } from '@/components/ui/Logo'

/**
 * Shown instead of a blank page or a technical error screen if a page fails while drawing.
 * The details go to the browser console for developers; people see what to do next.
 */
export function RouteError() {
  const error = useRouteError()

  useEffect(() => {
    console.error('Page error:', error)
  }, [error])

  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <title>Something went wrong – Jarvis</title>
      <div className="flex max-w-md flex-col items-center gap-4">
        <JarvisMark size={44} />
        <h1 className="font-display text-2xl font-semibold">Something went wrong on this page</h1>
        <p className="text-muted">Reload the page to try again. If it keeps happening, tell the Jarvis team.</p>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-11 rounded-[10px] bg-ink px-5 font-medium text-hull hover:bg-white"
          >
            Reload page
          </button>
          <Link
            to="/login"
            reloadDocument
            className="inline-flex h-11 items-center rounded-[10px] border border-line px-5 font-medium hover:bg-panel"
          >
            Go to sign in
          </Link>
        </div>
      </div>
    </main>
  )
}
