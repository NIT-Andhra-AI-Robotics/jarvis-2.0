import type { ComponentProps } from 'react'
import { Progress as ProgressPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

interface ProgressProps extends ComponentProps<typeof ProgressPrimitive.Root> {
  /** Class for the filled part, e.g. to colour it by status. */
  indicatorClassName?: string
}

/** shadcn/ui Progress, styled with the Jarvis tokens. `value` is 0–100. */
export function Progress({ className, indicatorClassName, value, ...props }: ProgressProps) {
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={value}
      className={cn('relative h-1 w-full overflow-hidden rounded-full bg-line', className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn('h-full w-full flex-1 rounded-full bg-arc transition-transform duration-300 ease-out', indicatorClassName)}
        style={{ transform: `translateX(-${100 - (value ?? 0)}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}
