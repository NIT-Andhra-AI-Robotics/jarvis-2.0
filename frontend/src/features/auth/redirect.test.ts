import { describe, expect, it } from 'vitest'
import { pathAfterSignIn } from './redirect'

describe('pathAfterSignIn (redirect after sign-in)', () => {
  it('returns to an in-app page', () => {
    expect(pathAfterSignIn({ from: '/chat' })).toBe('/chat')
    expect(pathAfterSignIn({ from: '/documents?folder=1#x' })).toBe('/documents?folder=1#x')
  })

  it.each([
    '//evil.example',
    '/\\evil.example',
    '/chat\\..\\x',
    'https://evil.example',
    'javascript:alert(1)',
    'chat',
    '/chat\nSet-Cookie: x',
    '/with space',
    `/${'a'.repeat(600)}`,
  ])('refuses %j and goes to the chat instead', (from) => {
    expect(pathAfterSignIn({ from })).toBe('/chat')
  })

  it('never sends someone back to the sign-in pages', () => {
    expect(pathAfterSignIn({ from: '/login' })).toBe('/chat')
    expect(pathAfterSignIn({ from: '/signup?x=1' })).toBe('/chat')
  })

  it('handles missing or odd state', () => {
    expect(pathAfterSignIn(undefined)).toBe('/chat')
    expect(pathAfterSignIn(null)).toBe('/chat')
    expect(pathAfterSignIn({ from: 42 })).toBe('/chat')
  })
})
