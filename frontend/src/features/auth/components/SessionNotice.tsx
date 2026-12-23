import { Link } from 'react-router'
import { useAuth } from '../session'

/**
 * A short note above the login form about the current session: it ended, it couldn't be checked,
 * or the person is a guest. It is a status (read out politely), not an error alert.
 */
export function SessionNotice() {
  const status = useAuth((s) => s.status)
  const expired = useAuth((s) => s.expired)
  const checkError = useAuth((s) => s.checkError)
  const check = useAuth((s) => s.check)

  let content = null
  if (expired) {
    content = <p>Your session ended. Sign in again to continue.</p>
  } else if (status === 'guest') {
    content = (
      <p>
        You're using Jarvis as a guest (not signed in).{' '}
        <Link to="/chat" className="font-medium text-arc hover:underline">
          Back to the chat
        </Link>
      </p>
    )
  } else if (checkError) {
    content = (
      <p>
        Couldn't check whether you're already signed in. {checkError}{' '}
        <button type="button" onClick={() => void check()} className="font-medium text-arc hover:underline">
          Check again
        </button>
      </p>
    )
  }

  if (!content) return null
  return (
    <div role="status" className="mb-6 rounded-[10px] border border-line bg-panel px-3.5 py-3 text-[14px] leading-snug text-ink/90">
      {content}
    </div>
  )
}
