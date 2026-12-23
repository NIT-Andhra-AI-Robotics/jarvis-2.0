import { lazy, Suspense, type ReactNode } from 'react'

// Pages downloaded only when first opened, which keeps the first download (sign-in pages) small.
// Sign-in and sign-up stay in the first download so switching between them is instant.

const LazyChatPage = lazy(() => import('@/pages/ChatPage').then((m) => ({ default: m.ChatPage })))
const LazyDocumentsPage = lazy(() => import('@/pages/DocumentsPage').then((m) => ({ default: m.DocumentsPage })))

/** Shown for a moment while a page's code downloads. */
export function PageLoading() {
  return (
    <p role="status" className="p-6 text-muted">
      Loading…
    </p>
  )
}

function Load({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageLoading />}>{children}</Suspense>
}

export function ChatPage() {
  return (
    <Load>
      <LazyChatPage />
    </Load>
  )
}

export function DocumentsPage() {
  return (
    <Load>
      <LazyDocumentsPage />
    </Load>
  )
}
