import axios from 'axios'
import { env } from './env'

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
