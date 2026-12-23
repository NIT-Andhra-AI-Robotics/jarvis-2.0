// What reaches the screen: tool-call links and Markdown answers (M2 and XSS checks).
// Rendered to HTML with React's own server renderer, so no browser is needed.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ToolCall } from '../types'
import { MarkdownMessage } from './MarkdownMessage'
import { ToolCallIndicator } from './ToolCallIndicator'

const call = (extra: Partial<ToolCall>): ToolCall => ({ key: 'k', name: 'web_search', status: 'completed', sources: [], ...extra })

describe('ToolCallIndicator (M2: unsafe source links)', () => {
  it('never renders javascript:, data: or other unsafe links, whatever the data came from', () => {
    const html = renderToStaticMarkup(
      <ToolCallIndicator
        defaultOpen
        calls={[
          call({
            // Bypasses the parsers on purpose, as damaged storage or a future code path might.
            sources: [
              { title: 'evil', url: 'javascript:alert(1)' },
              { title: 'data', url: 'data:text/html,<script>alert(1)</script>' },
              { title: 'vb', url: 'vbscript:x' },
              { title: 'creds', url: 'https://bank.example@evil.example' },
              { title: 'Good source', url: 'https://good.example/page' },
            ],
          }),
        ]}
      />,
    )
    expect(html).not.toMatch(/href="(javascript|data|vbscript):/i)
    expect(html).not.toContain('evil.example')
    expect(html).toContain('href="https://good.example/page"')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  it('shows only what the backend reported, as text (no HTML injection)', () => {
    const html = renderToStaticMarkup(
      <ToolCallIndicator defaultOpen calls={[call({ name: '<img src=x onerror=alert(1)>', summary: '<b>bold?</b>', arguments: { q: '<script>x</script>' } })]} />,
    )
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;b&gt;bold?&lt;/b&gt;')
  })

  it('limits how many inputs are listed', () => {
    const many = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, 'v']))
    const html = renderToStaticMarkup(<ToolCallIndicator defaultOpen calls={[call({ arguments: many })]} />)
    expect(html).toContain('and 5 more')
    expect(html).not.toContain('k14')
  })

  it('renders nothing without tool calls (no invented activity)', () => {
    expect(renderToStaticMarkup(<ToolCallIndicator calls={[]} />)).toBe('')
  })
})

describe('MarkdownMessage (answers from Jarvis)', () => {
  it('does not run or render raw HTML, unsafe links or images', () => {
    const html = renderToStaticMarkup(
      <MarkdownMessage
        content={'Hi <script>alert(1)</script> <img src=x onerror="alert(2)"> [click](javascript:alert(3)) [d](data:text/html,x) ![pic](https://example.com/a.png) [ok](https://ok.example)'}
      />,
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<img')
    expect(html).not.toMatch(/href="(javascript|data):/i)
    expect(html).toContain('href="https://ok.example/"')
    expect(html).toContain('[Image: pic]')
  })

  it('renders GitHub-style tables inside a scroll wrapper', () => {
    const html = renderToStaticMarkup(<MarkdownMessage content={'| a | b |\n|---|---|\n| 1 | 2 |'} />)
    expect(html).toContain('<div class="chat-table"><table>')
  })
})
