import type { ToolCall, ToolCallStatus, ToolSource } from './types'

// Reads the optional `tool_calls` list from a backend answer (docs/api-contract.md §4.1).
// Today's backend never sends it, so this returns an empty list and no indicator is shown.
// Nothing here invents data: entries that are not well formed are left out, never filled in.

const STATUSES: readonly ToolCallStatus[] = ['running', 'completed', 'failed']

/** Longest summary or error kept from the server; the rest is cut so one bad tool can't flood the screen. */
const MAX_TEXT = 300
const MAX_SOURCES = 10
/** At most this many tool calls are kept per answer; a runaway agent can't flood the screen. */
export const MAX_TOOL_CALLS = 20

/** Friendly names for the tools the Jarvis MCP server has today. Unknown tools keep their own name. */
const TOOL_LABELS: Record<string, string> = {
  add: 'Calculator',
  run_code: 'Run code',
  web_search: 'Web search',
  search_documents: 'Search documents',
  ask_documents: 'Ask documents',
}

export function toolLabel(name: string): string {
  return TOOL_LABELS[name] ?? name
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shortText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text) return undefined
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text
}

/**
 * Returns the link only if it is a real, absolute http(s) address, so a link can never run a script
 * (javascript:, data:, vbscript:, file:, blob:… are all rejected). Addresses with a user name or
 * password in them (https://bank.com@evil.com) are rejected too: they are a phishing trick.
 */
export function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    if (url.username || url.password) return undefined
    return url.href
  } catch {
    return undefined
  }
}

function parseSources(value: unknown): ToolSource[] {
  if (!Array.isArray(value)) return []
  const sources: ToolSource[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const url = safeHttpUrl(item.url)
    if (!url) continue
    sources.push({ url, title: shortText(item.title) ?? new URL(url).hostname })
    if (sources.length === MAX_SOURCES) break
  }
  return sources
}

/** The model's input to the tool. The backend may send it as an object or as a JSON string. */
function parseArguments(value: unknown): Record<string, unknown> | undefined {
  if (isRecord(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return isRecord(parsed) ? parsed : undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

function parseOne(value: unknown, index: number): ToolCall | null {
  if (!isRecord(value)) return null
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  const status = STATUSES.find((s) => s === value.status)
  // Without a name and a status there is nothing true to show, so the entry is skipped.
  if (!name || !status) return null

  const duration = value.duration_ms
  return {
    key: typeof value.id === 'string' && value.id ? `${value.id}-${index}` : `tool-${index}`,
    name,
    arguments: parseArguments(value.arguments),
    status,
    summary: shortText(value.summary),
    sources: parseSources(value.sources),
    error: shortText(value.error),
    durationMs: typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : undefined,
  }
}

/** Tool calls from a backend answer, in the order the backend listed them (at most MAX_TOOL_CALLS). */
export function parseToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return []
  return value
    .map(parseOne)
    .filter((call): call is ToolCall => call !== null)
    .slice(0, MAX_TOOL_CALLS)
}

/**
 * Tool calls read back from browser storage. Storage can be old, damaged or edited, so every field is
 * checked again exactly like data from the server: anything not well formed is dropped.
 */
export function restoreToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return []
  const calls: ToolCall[] = []
  value.forEach((item, index) => {
    if (!isRecord(item)) return
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    const status = STATUSES.find((s) => s === item.status)
    if (!name || !status) return
    const duration = item.durationMs
    calls.push({
      key: typeof item.key === 'string' && item.key ? item.key : `tool-${index}`,
      name,
      arguments: isRecord(item.arguments) ? item.arguments : undefined,
      status,
      summary: shortText(item.summary),
      sources: parseSources(item.sources),
      error: shortText(item.error),
      durationMs: typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : undefined,
    })
  })
  return calls.slice(0, MAX_TOOL_CALLS)
}
