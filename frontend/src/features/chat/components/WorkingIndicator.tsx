import { useEffect, useState } from 'react'

function formatElapsed(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`
}

/**
 * Shown while waiting for Jarvis's answer. The backend sends nothing until the whole answer is ready,
 * so this shows only what is true: that it is working, and for how long. No fake typing, no guessed tools.
 */
export function WorkingIndicator({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const seconds = Math.max(0, Math.floor((now - since) / 1000))

  return (
    <div className="flex gap-3" data-testid="working-indicator">
      <span className="relative mt-1.5 ml-2 flex size-3 shrink-0" aria-hidden="true">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber/60 motion-reduce:animate-none" />
        <span className="relative inline-flex size-3 rounded-full bg-amber" />
      </span>
      <div className="ml-1.5 text-[14px]">
        <p className="text-ink/90">
          Jarvis is working…{' '}
          {/* The ticking seconds are hidden from screen readers so they aren't read out every second. */}
          <span className="text-muted tabular-nums" aria-hidden="true">
            {formatElapsed(seconds)}
          </span>
        </p>
        {seconds >= 20 && (
          <p className="mt-1 text-[13px] text-muted">
            Answers that need a web search or your documents can take a minute or more.
          </p>
        )}
      </div>
    </div>
  )
}
