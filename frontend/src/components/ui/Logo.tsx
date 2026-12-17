interface MarkProps {
  size?: number
  /** Play the one-time "power on" animation (used on the sign-in screens). */
  animated?: boolean
  className?: string
}

/** The Jarvis mark: a segmented outer ring, an open inner ring and a glowing core. Original artwork. */
export function JarvisMark({ size = 40, animated = false, className = '' }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={`${animated ? 'mark-animated' : ''} ${className}`}
    >
      <circle cx="60" cy="60" r="57" stroke="var(--color-arc)" strokeOpacity="0.22" strokeWidth="1" />
      {/* Segmented ring — spins up into place */}
      <g className="mark-spin">
        <circle
          cx="60"
          cy="60"
          r="48"
          stroke="var(--color-arc)"
          strokeWidth="3"
          strokeDasharray="20.13 5"
          transform="rotate(-90 60 60)"
        />
      </g>
      {/* Open ring — draws itself */}
      <path
        className="mark-ring"
        style={{ ['--ring-length' as string]: 170 }}
        d="M60 28a32 32 0 1 1-27.7 16"
        stroke="var(--color-ink)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle
        className="mark-ring mark-ring-late"
        style={{ ['--ring-length' as string]: 110 }}
        cx="60"
        cy="60"
        r="17"
        stroke="var(--color-arc)"
        strokeOpacity="0.5"
        strokeWidth="1.5"
      />
      <circle className="mark-core" cx="60" cy="60" r="8" fill="var(--color-arc)" />
    </svg>
  )
}

export function Wordmark({ className = '' }: { className?: string }) {
  return <span className={`font-display font-semibold tracking-[0.04em] ${className}`}>Jarvis</span>
}
