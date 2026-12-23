// Streaming (contract §4.3, proposed) and its browser compatibility. fetch is a test double that
// returns a real ReadableStream, so the real event parser, timeouts and clean-up are exercised.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NetworkError, toFriendlyError } from '@/lib/errors'
import { anySignal, MAX_EVENT_CHARS, streamMessage, UnexpectedResponseError } from './api'

const enc = new TextEncoder()

/** A response whose body delivers the given chunks; records whether the reader was cancelled. */
function sse(chunks: string[], status = 200, keepOpen = false) {
  const state = { cancelled: false }
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift()
      if (next !== undefined) controller.enqueue(enc.encode(next))
      else if (keepOpen) return new Promise<void>(() => undefined) // a server that keeps the connection open
      else controller.close()
    },
    cancel() {
      state.cancelled = true
    },
  })
  return { response: new Response(body, { status, headers: { 'Content-Type': 'text/event-stream' } }), state }
}

const handlers = () => ({ onToolStarted: vi.fn(), onToolFinished: vi.fn(), onDelta: vi.fn() })

describe('streamMessage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('reads events split across chunks, in order, and closes the connection after "done"', async () => {
    const { response, state } = sse(
      [
      'event: tool_call.started\ndata: {"id":"c1","name":"web_search","arguments":{"q":"x"}}\n\n',
      ': ping\n\nevent: answer.de',
      'lta\ndata: {"text":"Hel"}\r\n\r\nevent: answer.delta\ndata: {"text":"lo"}\n\n',
      'event: done\ndata: {"session_id":"s","answer":"Hello","tool_calls":[{"id":"c1","name":"web_search","status":"completed"}]}\n\n',
      'event: answer.delta\ndata: {"text":"ignored after done"}\n\n',
      ],
      200,
      true,
    )
    const fetchMock = vi.fn(() => Promise.resolve(response))
    vi.stubGlobal('fetch', fetchMock)
    const h = handlers()
    const answer = await streamMessage('s', 'hi', null, new AbortController().signal, h)
    expect(answer.answer).toBe('Hello')
    expect(answer.toolCalls).toHaveLength(1)
    expect(h.onToolStarted).toHaveBeenCalledOnce()
    expect(h.onDelta.mock.calls.map((c) => c[0] as string)).toEqual(['Hel', 'lo'])
    expect(state.cancelled).toBe(true)
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((init.headers as Record<string, string>)['X-Jarvis-Request']).toBe('1')
    expect(JSON.parse(init.body as string)).toEqual({ message: 'hi' }) // no client_message_id unless §4.5 is on
  })

  it('reports an "error" event as a problem from Jarvis', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(sse(['event: error\ndata: {"message":"model crashed"}\n\n']).response))
    await expect(streamMessage('s', 'hi', null, new AbortController().signal, handlers())).rejects.toThrow(
      'Jarvis ran into a problem: model crashed',
    )
  })

  it('reports a stream that ends without "done" as cut off', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(sse(['event: answer.delta\ndata: {"text":"x"}\n\n']).response))
    await expect(streamMessage('s', 'hi', null, new AbortController().signal, handlers())).rejects.toThrow(/cut off/)
  })

  it('refuses a stream that never ends an event (size limit) and closes it', async () => {
    const big = sse(['data: ' + 'x'.repeat(MAX_EVENT_CHARS + 10)], 200, true)
    vi.stubGlobal('fetch', () => Promise.resolve(big.response))
    await expect(streamMessage('s', 'hi', null, new AbortController().signal, handlers())).rejects.toBeInstanceOf(
      UnexpectedResponseError,
    )
    expect(big.state.cancelled).toBe(true)
  })

  it('turns an HTTP error into a status the app understands (e.g. 404 = conversation lost)', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"detail":"Session not found"}', { status: 404 })))
    const error: unknown = await streamMessage('s', 'hi', null, new AbortController().signal, handlers()).catch(
      (e: unknown) => e,
    )
    expect(toFriendlyError(error).status).toBe(404)
  })

  it('reports "no answer at all" as can\'t reach the server — accurately, via NetworkError', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    const error: unknown = await streamMessage('s', 'hi', null, new AbortController().signal, handlers()).catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(NetworkError)
    expect(toFriendlyError(error).message).toMatch(/Can't reach the Jarvis server/)
  })

  it('still works, and Stop still works, in browsers without AbortSignal.any (M7)', async () => {
    vi.stubGlobal('AbortSignal', Object.assign(Object.create(AbortSignal) as typeof AbortSignal, { any: undefined }))
    let seenSignal: AbortSignal | undefined
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      seenSignal = init.signal ?? undefined
      return new Promise((_resolve, reject) =>
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
      )
    })
    const stop = new AbortController()
    const pending = streamMessage('s', 'hi', null, stop.signal, handlers())
    stop.abort()
    await expect(pending).rejects.toThrow('aborted')
    expect(seenSignal?.aborted).toBe(true)
  })
})

describe('anySignal', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('aborts when any input aborts, with or without AbortSignal.any', () => {
    for (const native of [true, false]) {
      if (!native) vi.stubGlobal('AbortSignal', Object.assign(Object.create(AbortSignal) as typeof AbortSignal, { any: undefined }))
      const a = new AbortController()
      const b = new AbortController()
      const combined = anySignal([a.signal, b.signal])
      expect(combined.aborted).toBe(false)
      b.abort()
      expect(combined.aborted).toBe(true)
      vi.unstubAllGlobals()
    }
  })

  it('is already aborted when an input already is', () => {
    vi.stubGlobal('AbortSignal', Object.assign(Object.create(AbortSignal) as typeof AbortSignal, { any: undefined }))
    const a = new AbortController()
    a.abort()
    expect(anySignal([a.signal, new AbortController().signal]).aborted).toBe(true)
  })
})
