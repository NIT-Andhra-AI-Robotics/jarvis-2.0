import { describe, expect, it } from 'vitest'
import { MAX_TOOL_CALLS, parseToolCalls, restoreToolCalls, safeHttpUrl } from './toolCalls'

describe('safeHttpUrl', () => {
  it('accepts absolute http(s) addresses', () => {
    expect(safeHttpUrl('https://www.espressif.com/a b')).toBe('https://www.espressif.com/a%20b')
    expect(safeHttpUrl(' http://example.com ')).toBe('http://example.com/')
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://example.com/1',
    'mailto:a@b.c',
    '//example.com/protocol-relative',
    '/relative/path',
    'https://user:pass@example.com',
    'https://bank.example@evil.example',
    '',
  ])('rejects %j', (url) => {
    expect(safeHttpUrl(url)).toBeUndefined()
  })

  it('rejects non-strings', () => {
    expect(safeHttpUrl(undefined)).toBeUndefined()
    expect(safeHttpUrl({ href: 'https://x.com' })).toBeUndefined()
  })
})

describe('parseToolCalls (backend data)', () => {
  it('keeps only well-formed calls and safe sources', () => {
    const calls = parseToolCalls([
      { id: 'a', name: 'web_search', arguments: '{"query":"x"}', status: 'completed', summary: '5 results',
        sources: [{ title: 'ok', url: 'https://ok.example' }, { title: 'bad', url: 'javascript:alert(1)' }], duration_ms: 12 },
      { name: '', status: 'completed' },
      { name: 'x', status: 'maybe' },
      'junk',
    ])
    expect(calls).toHaveLength(1)
    expect(calls[0].arguments).toEqual({ query: 'x' })
    expect(calls[0].sources).toEqual([{ title: 'ok', url: 'https://ok.example/' }])
  })

  it(`keeps at most ${MAX_TOOL_CALLS} calls`, () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: String(i), name: 'add', status: 'completed' }))
    expect(parseToolCalls(many)).toHaveLength(MAX_TOOL_CALLS)
  })

  it('returns nothing for anything that is not a list', () => {
    expect(parseToolCalls({ name: 'web_search' })).toEqual([])
    expect(parseToolCalls(undefined)).toEqual([])
  })
})

describe('restoreToolCalls (browser storage)', () => {
  it('re-checks saved calls exactly like server data', () => {
    const restored = restoreToolCalls([
      { key: 'k', name: 'web_search', status: 'completed',
        sources: [{ title: 'evil', url: 'javascript:alert(1)' }, { title: 'data', url: 'data:text/html,x' }, { url: 'https://fine.example' }] },
      { key: 'k2', name: 'x', status: 'completed', sources: null, arguments: 'not an object', durationMs: -5 },
      { name: 'no status' },
      null,
    ])
    expect(restored).toHaveLength(2)
    expect(restored[0].sources).toEqual([{ title: 'fine.example', url: 'https://fine.example/' }])
    expect(restored[1]).toMatchObject({ sources: [], arguments: undefined, durationMs: undefined })
  })

  it('returns an empty list for damaged values', () => {
    expect(restoreToolCalls(null)).toEqual([])
    expect(restoreToolCalls('x')).toEqual([])
  })
})
