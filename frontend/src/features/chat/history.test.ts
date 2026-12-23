import { describe, expect, it } from 'vitest'
import { reconcileWithServer } from './history'
import type { ChatMessage, Conversation } from './types'

let n = 0
const id = () => `id${++n}`
const m = (role: 'user' | 'assistant', content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: id(), role, content, createdAt: 0, toolCalls: [], ...extra,
})
const s = (role: 'user' | 'assistant', content: string, extra: Partial<ChatMessage> = {}) => ({ role, content, createdAt: 0, toolCalls: [], ...extra })
const stopped = (messages: ChatMessage[]): Conversation => ({
  id: 'c', sessionId: 's1', title: 't', createdAt: 0, updatedAt: 0, messages, waitingSince: null,
  failure: { kind: 'stopped', message: 'Stopped' },
})

describe('reconcileWithServer (H1: Retry must never lose a question)', () => {
  it('EXACT REVIEW FAILURE: question never reached the server -> kept, not answered', () => {
    const local = stopped([m('user', 'q1'), m('assistant', 'a1'), m('user', 'q2 IMPORTANT')])
    const result = reconcileWithServer(local, [s('user', 'q1'), s('assistant', 'a1')], id)
    expect(result.answered).toBe(false)
    expect(result.messages.map((x) => x.content)).toEqual(['q1', 'a1', 'q2 IMPORTANT'])
  })

  it('server answered this exact question -> its answer is used', () => {
    const local = stopped([m('user', 'q1'), m('assistant', 'a1'), m('user', 'q2')])
    const result = reconcileWithServer(local, [s('user', 'q1'), s('assistant', 'a1'), s('user', 'q2'), s('assistant', 'a2')], id)
    expect(result.answered).toBe(true)
    expect(result.messages.map((x) => x.content)).toEqual(['q1', 'a1', 'q2', 'a2'])
  })

  it('an identical EARLIER question that was answered is not mistaken for the new one', () => {
    const local = stopped([m('user', 'hello'), m('assistant', 'hi'), m('user', 'hello')])
    const result = reconcileWithServer(local, [s('user', 'hello'), s('assistant', 'hi')], id)
    expect(result.answered).toBe(false)
    expect(result.messages.map((x) => x.content)).toEqual(['hello', 'hi', 'hello'])
  })

  it('matches by client_message_id when both sides have it (§4.5)', () => {
    const local = stopped([m('user', 'same text', { clientMessageId: 'B' })])
    const server = [s('user', 'same text', { clientMessageId: 'A' }), s('assistant', 'old')]
    expect(reconcileWithServer(local, server, id).answered).toBe(false)
    const answeredServer = [...server, s('user', 'same text', { clientMessageId: 'B' }), s('assistant', 'new')]
    expect(reconcileWithServer(local, answeredServer, id).answered).toBe(true)
  })

  it('question received but not answered yet -> kept (from the server copy), not answered', () => {
    const local = stopped([m('user', 'q1')])
    const result = reconcileWithServer(local, [s('user', 'q1')], id)
    expect(result).toMatchObject({ answered: false })
    expect(result.messages.map((x) => x.content)).toEqual(['q1'])
  })

  it('keeps the browser copy when the server knows less (e.g. lost messages)', () => {
    const local = stopped([m('user', 'q1'), m('assistant', 'a1'), m('user', 'q2'), m('assistant', 'a2'), m('user', 'q3')])
    const result = reconcileWithServer(local, [s('user', 'q1'), s('assistant', 'a1')], id)
    expect(result.messages).toBe(local.messages)
    expect(result.answered).toBe(false)
  })

  it('with nothing pending, the server copy replaces the browser copy', () => {
    const local: Conversation = { ...stopped([m('user', 'q1'), m('assistant', 'a1')]), failure: null }
    const result = reconcileWithServer(local, [s('user', 'q1'), s('assistant', 'a1'), s('user', 'q2'), s('assistant', 'a2')], id)
    expect(result.messages).toHaveLength(4)
  })
})
