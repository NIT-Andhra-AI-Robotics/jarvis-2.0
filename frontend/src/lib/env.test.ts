import { describe, expect, it } from 'vitest'
import { readEnv } from './env'

describe('settings defaults', () => {
  it('turns guest access OFF by default in production builds', () => {
    expect(readEnv({ DEV: false }).guestAccess).toBe(false)
  })

  it('turns guest access ON by default in development', () => {
    expect(readEnv({ DEV: true }).guestAccess).toBe(true)
  })

  it('honours an explicit setting in either mode (demo deployments)', () => {
    expect(readEnv({ DEV: false, VITE_ENABLE_GUEST_ACCESS: 'true' }).guestAccess).toBe(true)
    expect(readEnv({ DEV: true, VITE_ENABLE_GUEST_ACCESS: 'false' }).guestAccess).toBe(false)
    expect(readEnv({ DEV: false, VITE_ENABLE_GUEST_ACCESS: ' TRUE ' }).guestAccess).toBe(true)
  })

  it('ignores typos and falls back to the safe default', () => {
    expect(readEnv({ DEV: false, VITE_ENABLE_GUEST_ACCESS: 'yes' }).guestAccess).toBe(false)
    expect(readEnv({ DEV: false, VITE_ENABLE_GUEST_ACCESS: '' }).guestAccess).toBe(false)
  })

  it('keeps every unconfirmed backend feature off by default', () => {
    const env = readEnv({ DEV: true })
    expect(env.authBackend).toBe(false)
    expect(env.chatStreaming).toBe(false)
    expect(env.chatServerHistory).toBe(false)
    expect(env.chatCancel).toBe(false)
    expect(env.googleAuthEnabled).toBe(false)
  })

  it('reads the API base and email domains', () => {
    const env = readEnv({ VITE_API_BASE_URL: 'https://x.test/api///', VITE_ALLOWED_EMAIL_DOMAINS: ' @A.edu, b.org ,' })
    expect(env.apiBaseUrl).toBe('https://x.test/api')
    expect(env.allowedEmailDomains).toEqual(['a.edu', 'b.org'])
    expect(readEnv({}).apiBaseUrl).toBe('/api')
  })
})
