// The chat store with the proposed server history switched on (VITE_CHAT_SERVER_HISTORY=true).
// The backend calls are replaced by test doubles; everything else (store, storage, reconciliation) is real.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  serverMessages: [] as { role: 'user' | 'assistant'; content: string; createdAt: number; toolCalls: [] }[],
  sent: [] as string[],
  historyError: null as Error | null,
}))

vi.mock('./api', async (importOriginal) => {
  const real = await importOriginal<typeof import('./api')>()
  return {
    ...real,
    createSession: vi.fn(() => Promise.resolve('s1')),
    listSessions: vi.fn(() => Promise.resolve([])),
    getSessionMessages: vi.fn(() =>
      api.historyError ? Promise.reject(api.historyError) : Promise.resolve(api.serverMessages),
    ),
    cancelMessage: vi.fn(() => Promise.resolve()),
    // The message request never reaches the server: it waits until the browser gives up (Stop).
    sendMessage: vi.fn((_session: string, text: string, _id: unknown, signal?: AbortSignal) => {
      api.sent.push(text)
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    }),
  }
})

async function loadStore() {
  vi.stubEnv('VITE_CHAT_SERVER_HISTORY', 'true')
  vi.resetModules()
  return import('./store')
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('chat store with server history (H1 regression)', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    api.sent = []
    api.historyError = null
    api.serverMessages = [
      { role: 'user', content: 'q1', createdAt: 1, toolCalls: [] },
      { role: 'assistant', content: 'a1', createdAt: 2, toolCalls: [] },
    ]
    localStorage.setItem(
      'jarvis-chat:guest',
      JSON.stringify({
        version: 1,
        state: { conversations: [{ id: 'c1', sessionId: 's1', title: 'Old chat', createdAt: 1, updatedAt: 2,
          waitingSince: null, failure: null,
          messages: [
            { id: 'm1', role: 'user', content: 'q1', createdAt: 1, toolCalls: [] },
            { id: 'm2', role: 'assistant', content: 'a1', createdAt: 2, toolCalls: [] },
          ] }] },
      }),
    )
  })
  afterEach(() => vi.unstubAllEnvs())

  it('EXACT REVIEW FAILURE: Stop before the question reached the server, then Retry -> question kept and resent', async () => {
    const { useChatStore } = await loadStore()
    const store = useChatStore.getState()
    store.openFor('guest')
    useChatStore.getState().selectConversation('c1')
    await flush()

    useChatStore.getState().send('q2 IMPORTANT')
    await flush()
    useChatStore.getState().stop('c1')
    expect(useChatStore.getState().conversations[0].failure?.kind).toBe('stopped')

    useChatStore.getState().retry('c1')
    await flush()
    await flush()

    const c = useChatStore.getState().conversations[0]
    expect(c.messages.map((m) => m.content)).toEqual(['q1', 'a1', 'q2 IMPORTANT'])
    expect(api.sent).toEqual(['q2 IMPORTANT', 'q2 IMPORTANT']) // sent again, not silently dropped
    expect(c.waitingSince).not.toBeNull()
  })

  it('Retry does not resend when the server check finds the chat is gone (404)', async () => {
    const { useChatStore } = await loadStore()
    const { HttpError } = await import('@/lib/errors') // after loadStore: the same module copy the store uses
    useChatStore.getState().openFor('guest')
    useChatStore.getState().selectConversation('c1')
    await flush()
    useChatStore.getState().send('q2')
    await flush()
    useChatStore.getState().stop('c1')

    api.historyError = new HttpError(404, { detail: 'Session not found' })
    useChatStore.getState().retry('c1')
    await flush()
    await flush()

    const c = useChatStore.getState().conversations[0]
    expect(c.failure?.kind).toBe('lost')
    expect(c.waitingSince).toBeNull()
    expect(api.sent).toEqual(['q2']) // not sent a second time into a conversation the server no longer has
    expect(c.messages.at(-1)?.content).toBe('q2') // the question is still kept
  })

  it('Retry uses the server answer (no resend) when the server did answer that question', async () => {
    const { useChatStore } = await loadStore()
    useChatStore.getState().openFor('guest')
    useChatStore.getState().selectConversation('c1')
    await flush()
    useChatStore.getState().send('q2')
    await flush()
    useChatStore.getState().stop('c1')
    api.serverMessages = [
      ...api.serverMessages,
      { role: 'user', content: 'q2', createdAt: 3, toolCalls: [] },
      { role: 'assistant', content: 'a2 from server', createdAt: 4, toolCalls: [] },
    ]
    useChatStore.getState().retry('c1')
    await flush()
    await flush()
    const c = useChatStore.getState().conversations[0]
    expect(c.messages.map((m) => m.content)).toEqual(['q1', 'a1', 'q2', 'a2 from server'])
    expect(c.failure).toBeNull()
    expect(c.waitingSince).toBeNull()
    expect(api.sent).toEqual(['q2'])
  })

  it('Stop during the server check really stops (the check is tracked like a request)', async () => {
    const { useChatStore } = await loadStore()
    useChatStore.getState().openFor('guest')
    useChatStore.getState().selectConversation('c1')
    await flush()
    useChatStore.getState().send('q2')
    await flush()
    useChatStore.getState().stop('c1')
    useChatStore.getState().retry('c1')
    useChatStore.getState().stop('c1') // before the server check answers
    await flush()
    await flush()
    const c = useChatStore.getState().conversations[0]
    expect(c.failure?.kind).toBe('stopped')
    expect(c.messages.at(-1)?.content).toBe('q2')
    expect(api.sent).toEqual(['q2'])
  })

  it('a removed chat is not brought back by the server list', async () => {
    const mod = await import('./api')
    vi.mocked(mod.listSessions).mockResolvedValue([{ sessionId: 's1', title: 'Old chat', createdAt: 1, updatedAt: 2 }])
    const { useChatStore } = await loadStore()
    useChatStore.getState().openFor('guest')
    useChatStore.getState().remove('c1')
    // Re-open (e.g. next visit): the server still lists s1, but it was removed here.
    useChatStore.setState({ owner: null })
    useChatStore.getState().openFor('guest')
    await flush()
    expect(useChatStore.getState().conversations).toEqual([])
  })
})

describe('chat store storage (M1 regression)', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('loads around damaged saved chats instead of failing', async () => {
    localStorage.clear()
    localStorage.setItem(
      'jarvis-chat:guest',
      JSON.stringify({ version: 1, state: { conversations: [
        { id: 'ok', title: 'Fine', sessionId: null, createdAt: 1, updatedAt: 1, waitingSince: null, failure: null,
          messages: [{ id: 'x', role: 'assistant', content: 'hi', toolCalls: null }, { role: 'user', content: 7 }] },
        { id: 'bad', title: 9, messages: [] },
      ] } }),
    )
    vi.resetModules()
    const { useChatStore } = await import('./store')
    expect(() => useChatStore.getState().openFor('guest')).not.toThrow()
    const conversations = useChatStore.getState().conversations
    expect(conversations.map((c) => c.id)).toEqual(['ok'])
    expect(conversations[0].messages).toHaveLength(1)
    expect(conversations[0].messages[0].toolCalls).toEqual([])
  })

  it('moves chats from the earlier build into the guest list without overwriting existing guest chats', async () => {
    localStorage.clear()
    const one = (id: string, title: string) => ({ id, title, sessionId: null, createdAt: 1, updatedAt: 1, waitingSince: null, failure: null, messages: [] })
    localStorage.setItem('jarvis-chat', JSON.stringify({ version: 1, state: { conversations: [one('old', 'From old build')] } }))
    localStorage.setItem('jarvis-chat:guest', JSON.stringify({ version: 1, state: { conversations: [one('g', 'Guest chat')] } }))
    vi.resetModules()
    const { useChatStore } = await import('./store')
    useChatStore.getState().openFor('guest')
    expect(useChatStore.getState().conversations.map((c) => c.id).sort()).toEqual(['g', 'old'])
    expect(localStorage.getItem('jarvis-chat')).toBeNull()
  })

  it('leaves unreadable old data alone instead of deleting it', async () => {
    localStorage.clear()
    localStorage.setItem('jarvis-chat', '{broken')
    vi.resetModules()
    const { useChatStore } = await import('./store')
    useChatStore.getState().openFor('guest')
    expect(localStorage.getItem('jarvis-chat')).toBe('{broken')
  })
})
