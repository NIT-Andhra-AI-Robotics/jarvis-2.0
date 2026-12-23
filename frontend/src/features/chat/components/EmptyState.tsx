import { Calculator, FileText, Globe } from 'lucide-react'
import { JarvisMark } from '@/components/ui/Logo'

// Example prompts for the three kinds of tools the Jarvis server has (web search, documents, sums).
// Picking one only fills the message box; nothing is sent until the person presses Enter or Send.
const EXAMPLES = [
  {
    icon: Globe,
    label: 'Search the web',
    prompt: 'Search the web for the main specifications of the ESP32-S3 and list your sources.',
  },
  {
    icon: FileText,
    label: 'Ask your documents',
    prompt: 'What do my uploaded documents say about the project timeline?',
  },
  {
    icon: Calculator,
    label: 'Quick calculation',
    prompt: 'What is 1234 + 5678?',
  },
] as const

/** The welcome screen of a new chat. */
export function EmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center px-5 py-10 text-center">
      <JarvisMark size={52} />
      <h2 className="mt-5 font-display text-[22px] font-semibold sm:text-2xl">What should Jarvis work on?</h2>
      <p className="mt-2 max-w-md text-[14.5px] text-muted">
        Jarvis can search the web, answer from your uploaded documents and do quick sums. Pick an example to fill in
        the message box, or write your own.
      </p>
      <ul className="mt-8 grid w-full max-w-2xl gap-3 sm:grid-cols-3">
        {EXAMPLES.map(({ icon: Icon, label, prompt }) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => onPick(prompt)}
              className="flex h-full w-full flex-col gap-2 rounded-[12px] border border-line bg-panel/60 p-3.5 text-left transition-colors hover:border-arc/50 hover:bg-panel"
            >
              <span className="flex items-center gap-2 text-[14px] font-medium text-ink">
                <Icon className="size-4 text-arc" aria-hidden="true" />
                {label}
              </span>
              <span className="text-[13.5px] leading-snug text-muted">{prompt}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
