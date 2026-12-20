# Jarvis 2.0 — Frontend (Core Chat & Authentication)

The web app people use to sign in and chat with Jarvis.

**Status:** Stage 1 — project setup, page routing, and the Login and Signup screens.
There is **no backend yet**, so signing in or signing up shows "Can't reach the Jarvis server".
That is expected: the forms make real requests and nothing is faked.

## Run it

Needs Node.js 22 or newer (tested on 22 and 24).

```sh
cd frontend
npm install          # first time only, and whenever package.json changes
cp .env.example .env.local   # optional: your own settings (Windows: copy .env.example .env.local)
npm run dev          # open the address it prints (usually http://localhost:5173)
```

Other commands:

| Command | What it does |
|---|---|
| `npm run build` | Type-checks, then builds the production files into `dist/` |
| `npm run typecheck` | Checks TypeScript types only |
| `npm run lint` | Checks code quality and accessibility rules (ESLint) — must show no warnings |
| `npm run preview` | Serves the built `dist/` locally |

## Settings (`.env.local`)

| Setting | Meaning |
|---|---|
| `VITE_API_BASE_URL` | Where API requests go. Keep `/api` in development. |
| `VITE_DEV_API_TARGET` | Backend address Vite forwards `/api` to in development. |
| `VITE_DEV_DOCS_API_TARGET` | Address of the Jarvis MCP server, which serves the document API (`/api/kb`, `/api/documents`, `/api/folders`). Default `http://127.0.0.1:8000`. |
| `VITE_ENABLE_GOOGLE_AUTH` | `true` shows "Continue with Google". Keep `false` until the backend supports it. |
| `VITE_ALLOWED_EMAIL_DOMAINS` | Comma-separated college email domains for signup. Empty = any email. |

## Folder structure

```
src/
  app/            app-wide setup — router.tsx lists every page address
  pages/          one file per screen (Login, Signup, Chat placeholder, 404)
  features/
    auth/         everything about signing in: forms, checks, API calls, data types
  components/ui/  reusable building blocks (Button, TextField, PasswordField, Alert, Logo)
  lib/            shared helpers: settings (env), Axios client (http), error messages (errors)
  styles/         Tailwind setup and the design tokens (colours, fonts)
```

Each feature keeps its own screens, logic and API calls together, so chat (next stage) lives in
`features/chat/` without touching auth.

## How it talks to the backend

- Normal requests use the Axios client in `src/lib/http.ts`, with cookies included.
- The session is expected to be an **httpOnly cookie** set by the backend (the browser can't read it,
  which protects it from malicious scripts). No tokens are stored in the browser.
- In development, Vite forwards `/api/...` to `VITE_DEV_API_TARGET`, so the browser sees one origin.
- Endpoints and data shapes are in `docs/api-contract.md` (added in the next stage, for agreement
  with the backend team).

## Documents page (`/documents`)

Upload documents into the knowledge base and organise them in folders.

- **Upload:** drag files onto the drop area or click it to browse (PDF, DOCX, PPTX, TXT, up to 50 MB). Each file gets a row with its type, size and a small progress bar that shows *Uploading*, then *Processing* (reading, indexing), then *Completed* or *Failed* with the reason. The × cancels an upload or its processing.
- **Files:** a folder tree with document counts. Click a folder to make it the upload target, use ⋯ to create subfolders or rename, move or delete, and drag a document onto a folder to move it. Each document shows its type, size, upload date and status. Search matches names and folder paths.
- **Open:** click a document (or ⋯ → Open) to see the text the RAG pipeline extracted from it, by page, slide, section or line range. PDF and TXT files also have *Open original*, which shows the file in a new tab; every type can be downloaded.

Code: `src/features/documents/` (API calls, TanStack Query hooks, upload queue, components) and `src/pages/DocumentsPage.tsx`. Shared shadcn/ui components are in `src/components/ui/` (`progress`, `dropdown-menu`, `dialog`), and `components.json` lets `npx shadcn@latest add <name>` add more.

The page needs the Jarvis MCP server running, because it serves the document API:

```sh
python -m pip install -r mcp/requirements.txt
python mcp/server.py        # http://127.0.0.1:8000
```
