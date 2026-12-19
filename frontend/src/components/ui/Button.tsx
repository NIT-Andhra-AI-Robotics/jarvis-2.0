import type { ButtonHTMLAttributes } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

type Variant = 'primary' | 'secondary'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  /** Shows a spinner and blocks clicks while an action is running. */
  loading?: boolean
}

const styles: Record<Variant, string> = {
  primary: 'bg-ink text-hull hover:bg-white disabled:bg-ink/60',
  secondary: 'border border-line bg-transparent text-ink hover:border-muted hover:bg-panel',
}

export function Button({
  variant = 'primary',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      // cn() lets a caller's classes (e.g. w-auto) replace the defaults instead of fighting them.
      className={cn(
        'inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] px-4 text-[15px] font-medium transition-colors disabled:cursor-not-allowed',
        styles[variant],
        className,
      )}
      {...rest}
    >
      {loading && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
}
