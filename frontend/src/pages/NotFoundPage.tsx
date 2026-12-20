import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <title>Page not found – Jarvis</title>
      <div className="max-w-sm text-center">
        <p className="font-display text-5xl font-semibold text-arc">404</p>
        <h1 className="mt-4 font-display text-2xl font-semibold">This page doesn't exist</h1>
        <p className="mt-2 text-muted">Check the address, or go back to sign in.</p>
        <Link to="/login" className="mt-6 inline-block font-medium text-arc hover:underline">
          Go to sign in
        </Link>
      </div>
    </main>
  )
}
