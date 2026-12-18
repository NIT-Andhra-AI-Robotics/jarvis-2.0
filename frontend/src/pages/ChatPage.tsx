import { Link } from 'react-router'
import { JarvisMark } from '@/components/ui/Logo'

// Placeholder. The real chat (sidebar, streaming replies, tool-call indicators) is built in a later stage,
// and this page will then require sign-in.
export function ChatPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <title>Chat – Jarvis</title>
      <div className="flex max-w-sm flex-col items-center text-center">
        <JarvisMark size={56} />
        <h1 className="mt-6 font-display text-2xl font-semibold">Chat isn't built yet</h1>
        <p className="mt-2 text-muted">This screen is coming in the next stage.</p>
        <Link to="/documents" className="mt-6 font-medium text-arc hover:underline">
          Upload documents
        </Link>
        <Link to="/login" className="mt-3 text-[14px] text-muted hover:text-ink hover:underline">
          Back to sign in
        </Link>
      </div>
    </main>
  )
}
