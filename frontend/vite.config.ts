import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

/**
 * The chat backend's routes have no /api prefix (POST /sessions, not /api/sessions),
 * so /api/sessions is forwarded as /sessions. See docs/api-contract.md, section 1.
 */
function stripApiPrefix(path: string): string {
  const rest = path.replace(/^\/api(?=[/?]|$)/, '')
  return rest.startsWith('/') ? rest : `/${rest}`
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      // In development the browser talks only to Vite; Vite forwards /api to the backend.
      // Same-origin requests keep the backend's session cookie simple (no CORS setup needed).
      // Knowledge base routes are served by the MCP server (mcp/server.py), not the chat backend.
      // Vite uses the first matching entry, so these must come before '/api'.
      proxy: {
        ...Object.fromEntries(
          ['/api/kb', '/api/documents', '/api/folders'].map((path) => [
            path,
            { target: env.VITE_DEV_DOCS_API_TARGET || 'http://127.0.0.1:8000', changeOrigin: true },
          ]),
        ),
        '/api': {
          target: env.VITE_DEV_API_TARGET || 'http://127.0.0.1:8001',
          changeOrigin: true,
          rewrite: stripApiPrefix,
        },
      },
    },
  }
})
