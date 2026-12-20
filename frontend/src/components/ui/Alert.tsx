import type { ReactNode } from 'react'
import { CircleAlert, Info } from 'lucide-react'

interface AlertProps {
  tone?: 'error' | 'info'
  children: ReactNode
}

/** A message box for problems or notes that apply to a whole form or page. */
export function Alert({ tone = 'error', children }: AlertProps) {
  const isError = tone === 'error'
  const Icon = isError ? CircleAlert : Info

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`flex gap-2.5 rounded-[10px] border px-3.5 py-3 text-[14px] leading-snug ${
        isError ? 'border-danger/40 bg-danger/10 text-ink' : 'border-line bg-panel text-ink/90'
      }`}
    >
      <Icon className={`mt-px size-4 shrink-0 ${isError ? 'text-danger' : 'text-arc'}`} aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}
