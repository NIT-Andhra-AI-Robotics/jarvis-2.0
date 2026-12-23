import { describe, expect, it } from 'vitest'
import { addRemoved, combineLegacy, mergeFromOtherTab, parseStored, restoreSaved, type SavedChats } from './persistence'
import type { Conversation } from './types'

const conv = (id: string, extra: Partial<Conversation> = {}): Conversation => ({
  id, sessionId: `s-${id}`, title: id, createdAt: 1, updatedAt: 1, messages: [], waitingSince: null, failure: null, ...extra,
})
const saved = (conversations: Conversation[], removed = { ids: [] as string[], sessions: [] as string[] }): SavedChats => ({ conversations, removed })

describe('restoreSaved (M1: damaged browser storage)', () => {
  it('returns null for data that is not chat data at all', () => {
    expect(restoreSaved(null)).toBeNull()
    expect(restoreSaved({ conversations: 'oops' })).toBeNull()
    expect(parseStored('{not json')).toBeNull()
    expect(parseStored(null)).toBeNull()
  })

  it('skips damaged conversations and damaged messages instead of crashing', () => {
    const result = restoreSaved({
      conversations: [
        { id: 'good', title: 'Good', sessionId: 's', createdAt: 5, updatedAt: 6, waitingSince: null, failure: null,
          messages: [
            { id: 'm1', role: 'user', content: 'hi', createdAt: 1, toolCalls: [] },
            { id: 'm2', role: 'assistant', content: 5, toolCalls: null },        // content not text -> skipped
            { id: 'm3', role: 'system', content: 'x' },                        // unknown role -> skipped
            null,                                                             // -> skipped
            { role: 'assistant', content: 'ok', toolCalls: null },            // toolCalls null -> []
          ] },
        { id: 'no-messages', title: 'x', messages: 'nope' },                  // -> skipped
        { title: 'no id', messages: [] },                                     // -> skipped
        'junk',
      ],
    })
    expect(result?.conversations.map((c) => c.id)).toEqual(['good'])
    const messages = result!.conversations[0].messages
    expect(messages.map((m) => m.content)).toEqual(['hi', 'ok'])
    expect(messages[1].toolCalls).toEqual([])
    expect(messages[1].id).toBe('good-m4')
  })

  it('re-checks saved tool-call links (M2) and failures', () => {
    const result = restoreSaved({
      conversations: [{ id: 'c', title: 't', messages: [
        { id: 'a', role: 'assistant', content: 'x', toolCalls: [{ key: 'k', name: 'web_search', status: 'completed',
          sources: [{ title: 'evil', url: 'javascript:alert(1)' }] }] }], failure: { kind: 'hacked', message: 'x' } }],
    })
    const c = result!.conversations[0]
    expect(c.messages[0].toolCalls[0].sources).toEqual([])
    expect(c.failure).toBeNull()
  })

  it('never restores a chat as still waiting (it becomes "interrupted")', () => {
    const result = restoreSaved({ conversations: [{ id: 'c', title: 't', messages: [], waitingSince: 123, failure: null }] }, 'gone')
    expect(result!.conversations[0]).toMatchObject({ waitingSince: null, failure: { kind: 'interrupted', message: 'gone' } })
  })

  it('drops duplicate ids', () => {
    expect(restoreSaved({ conversations: [conv('a'), conv('a')] })!.conversations).toHaveLength(1)
  })
})

describe('mergeFromOtherTab (cross-tab)', () => {
  it("takes the other tab's version, but keeps chats this tab is still waiting on", () => {
    const mine = saved([conv('a', { title: 'mine', updatedAt: 9 }), conv('b')])
    const theirs = saved([conv('a', { title: 'theirs' }), conv('b', { title: 'b2' })])
    const merged = mergeFromOtherTab(mine, theirs, new Set(['a']))
    expect(merged.conversations.find((c) => c.id === 'a')!.title).toBe('mine')
    expect(merged.conversations.find((c) => c.id === 'b')!.title).toBe('b2')
  })

  it('keeps the newer copy of a chat (an answer that arrived here is not overwritten by a stale copy)', () => {
    const answered = conv('a', { updatedAt: 20, messages: [
      { id: '1', role: 'user', content: 'q', createdAt: 1, toolCalls: [] },
      { id: '2', role: 'assistant', content: 'answer', createdAt: 20, toolCalls: [] }] })
    const stale = conv('a', { updatedAt: 10, failure: { kind: 'interrupted', message: 'x' },
      messages: [{ id: '1', role: 'user', content: 'q', createdAt: 1, toolCalls: [] }] })
    const merged = mergeFromOtherTab(saved([answered]), saved([stale]), new Set())
    expect(merged.conversations[0].messages).toHaveLength(2)
    expect(merged.needsSave).toBe(true)
    // and the other way round: their newer copy replaces my older one
    expect(mergeFromOtherTab(saved([stale]), saved([answered]), new Set()).conversations[0].messages).toHaveLength(2)
  })

  it('keeps a chat just created in this tab that the other tab did not know about, and asks to save', () => {
    const merged = mergeFromOtherTab(saved([conv('new', { updatedAt: 9 }), conv('old')]), saved([conv('old')]), new Set())
    expect(merged.conversations.map((c) => c.id)).toEqual(['new', 'old'])
    expect(merged.needsSave).toBe(true)
  })

  it('respects a removal made in the other tab', () => {
    const merged = mergeFromOtherTab(
      saved([conv('gone'), conv('stay')]),
      saved([conv('stay')], { ids: ['gone'], sessions: ['s-gone'] }),
      new Set(),
    )
    expect(merged.conversations.map((c) => c.id)).toEqual(['stay'])
    expect(merged.needsSave).toBe(false)
  })

  it('does not save back when nothing is missing from the other tab (no ping-pong)', () => {
    expect(mergeFromOtherTab(saved([conv('a')]), saved([conv('a')]), new Set()).needsSave).toBe(false)
  })
})

describe('removals and old saved chats', () => {
  it('remembers removed chats by id and server session', () => {
    expect(addRemoved({ ids: [], sessions: [] }, conv('x'))).toEqual({ ids: ['x'], sessions: ['s-x'] })
  })

  it('combines chats from the earlier build with the guest list without overwriting', () => {
    const out = combineLegacy(saved([conv('a', { title: 'guest copy' })]), saved([conv('a', { title: 'old' }), conv('b')]))
    expect(out.conversations.map((c) => `${c.id}:${c.title}`)).toEqual(['a:guest copy', 'b:b'])
  })
})
