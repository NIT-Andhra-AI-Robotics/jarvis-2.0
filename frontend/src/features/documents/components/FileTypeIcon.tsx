import { cn } from '@/lib/utils'
import { extLabel } from '../format'

const TONES: Record<string, string> = {
  '.pdf': 'text-[#ff8f86] border-[#ff8f86]/40 bg-[#ff8f86]/8',
  '.docx': 'text-[#7fb2ff] border-[#7fb2ff]/40 bg-[#7fb2ff]/8',
  '.pptx': 'text-[#ffad6b] border-[#ffad6b]/40 bg-[#ffad6b]/8',
  '.txt': 'text-muted border-line bg-field',
}

/** A small page shape with the file type written on it, coloured per type. */
export function FileTypeIcon({ ext, className }: { ext: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid h-8 w-7 shrink-0 place-items-end justify-center rounded-[4px_9px_4px_4px] border pb-1 font-sans text-[7.5px] font-bold tracking-wide',
        TONES[ext] ?? TONES['.txt'],
        className,
      )}
    >
      {extLabel(ext).slice(0, 4)}
    </span>
  )
}
