import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError, NetworkError, toFriendlyError } from './errors'

const UNREACHABLE = "Can't reach the Jarvis server. Check that the backend is running, then try again."

function axiosResponse(status: number, data: unknown) {
  return new AxiosError('x', 'ERR', undefined, undefined, {
    status,
    data,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
  })
}

describe('toFriendlyError', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('treats a NetworkError as "can\'t reach the server"', () => {
    expect(toFriendlyError(new NetworkError()).message).toBe(UNREACHABLE)
  })

  it('says "offline" when the browser knows it is offline', () => {
    vi.stubGlobal('navigator', { onLine: false })
    expect(toFriendlyError(new NetworkError()).message).toMatch(/You're offline/)
  })

  it('does NOT mistake an ordinary code bug (TypeError) for a network problem', () => {
    expect(toFriendlyError(new TypeError("Cannot read properties of undefined (reading 'x')")).message).toBe(
      'Something went wrong. Try again.',
    )
  })

  it('reads fetch errors (HttpError) like Axios errors', () => {
    const e = toFriendlyError(new HttpError(404, { detail: 'Session not found' }))
    expect(e.status).toBe(404)
    expect(e.detail).toBe('Session not found')
  })

  it('never shows FastAPI wording such as "Not Found" to people', () => {
    expect(toFriendlyError(axiosResponse(404, { detail: 'Not Found' })).message).toBe(
      'The server does not support this yet.',
    )
  })

  it('maps a 422 list to form fields and handles plain-text 500s', () => {
    const e = toFriendlyError(axiosResponse(422, { detail: [{ loc: ['body', 'message'], msg: 'too short' }] }))
    expect(e.fields).toEqual({ message: 'too short' })
    expect(toFriendlyError(axiosResponse(500, 'Internal Server Error')).message).toMatch(/ran into a problem/)
  })

  it('treats gateway errors as "can\'t reach the server"', () => {
    expect(toFriendlyError(axiosResponse(502, '')).message).toBe(UNREACHABLE)
  })
})
