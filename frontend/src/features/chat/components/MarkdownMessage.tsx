import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { safeHttpUrl } from '../toolCalls'

// Jarvis's answers are Markdown (headings, lists, tables, code). remark-gfm adds GitHub-style
// tables, strikethrough, task lists and bare links. Raw HTML in an answer is shown as text, never run.

const components: Components = {
  // Links open in a new tab, and only real web addresses become links.
  a: ({ href, children }) => {
    const url = safeHttpUrl(href)
    if (!url) return <span>{children}</span>
    return (
      <a href={url} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    )
  },
  // Images are not loaded automatically (they could track the reader); they become a link instead.
  img: ({ src, alt }) => {
    const url = safeHttpUrl(src)
    const label = alt ? `Image: ${alt}` : 'Image'
    if (!url) return <span>[{label}]</span>
    return (
      <a href={url} target="_blank" rel="noopener noreferrer">
        [{label}]<span className="sr-only"> (opens in a new tab)</span>
      </a>
    )
  },
  // Wide tables scroll sideways inside the message instead of stretching the page.
  table: ({ children }) => (
    <div className="chat-table">
      <table>{children}</table>
    </div>
  ),
}

export function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="chat-markdown">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </Markdown>
    </div>
  )
}
