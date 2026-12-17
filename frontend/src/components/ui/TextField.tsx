import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  /** Error message; also marks the input invalid for screen readers. */
  error?: string
  /** Helper text shown when there is no error. */
  hint?: string
  /** Optional element inside the right edge of the input (e.g. show-password button). */
  trailing?: ReactNode
  ref?: Ref<HTMLInputElement>
}

export function TextField({ label, error, hint, trailing, id, className = '', ref, ...rest }: TextFieldProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const messageId = `${inputId}-message`
  const message = error || hint

  return (
    <div className={className}>
      <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-ink/85">
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? messageId : undefined}
          // 16px text on phones stops iOS Safari from zooming in when the field is tapped.
          // Focus shows as a 2px coloured edge (border + ring) instead of the default outline.
          className={`h-11 w-full rounded-[10px] border bg-field px-3.5 text-base text-ink placeholder:text-muted/60 transition-colors focus:outline-none focus:ring-1 focus-visible:outline-none sm:text-[15px] ${
            error
              ? 'border-danger/70 focus:border-danger focus:ring-danger'
              : 'border-line hover:border-muted/60 focus:border-arc focus:ring-arc'
          } ${trailing ? 'pr-11' : ''}`}
          {...rest}
        />
        {trailing && <div className="absolute inset-y-0 right-0 flex items-center">{trailing}</div>}
      </div>
      {message && (
        <p id={messageId} className={`mt-1.5 text-[13px] ${error ? 'text-danger' : 'text-muted'}`}>
          {message}
        </p>
      )}
    </div>
  )
}
