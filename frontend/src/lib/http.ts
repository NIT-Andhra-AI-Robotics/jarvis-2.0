import axios from 'axios'
import { env } from './env'

/**
 * Header sent with every request that changes something (anything but GET/HEAD/OPTIONS).
 * A plain web page on another site can't add custom headers without the browser asking this server
 * first (CORS preflight), so a server that requires this header can reject forged requests.
 * The Jarvis MCP server already requires it for document changes. The chat backend does not check it
 * yet; that is proposed in docs/backend-handoff.md (request-forgery protection).
 */
export const CSRF_HEADER = 'X-Jarvis-Request'

const SAFE_METHODS = new Set(['get', 'head', 'options'])

/**
 * Shared Axios client for normal (non-streaming) requests.
 * withCredentials sends the backend's session cookie with every request.
 */
export const http = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
})

http.interceptors.request.use((config) => {
  if (!SAFE_METHODS.has((config.method ?? 'get').toLowerCase())) config.headers.set(CSRF_HEADER, '1')
  return config
})
