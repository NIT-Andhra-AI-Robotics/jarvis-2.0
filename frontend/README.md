# Jarvis 2.0 — Frontend (Core Chat & Authentication)

The web app people use to sign in and chat with Jarvis.

**Status:** Stage 2 complete on the frontend: sign-in screens, guest access, the chat screen and the tool-call panel.

- **Chat** works with the real Jarvis backend (`POST /sessions`, `POST /sessions/{id}/messages`).
- **Login and Signup** make real requests, but the backend has **no sign-in endpoints yet**, so they show an
  error ("Can't reach the Jarvis server", or "The server does not support this yet" when the backend is running).
  Nothing is faked. Until sign-in exists, use **Continue without signing in** (guest access) to reach the chat.
- Features that need backend work (sign-in, tool data, streaming, server history, real Stop) are built on the
  frontend and switched off by settings until the backend has them: see `docs/backend-handoff.md`.

## Tests

```bash
npm test            # runs all automated tests once (Vitest, a few seconds)
npm run test:watch  # re-runs tests while you edit
```

Tests live next to the code (`*.test.ts` / `*.test.tsx`) and run in Node with happy-dom, so no browser
has to be installed. They cover the riskiest logic: settings defaults, error messages, sign-in state and
redirects, browser-storage validation, cross-tab merging, server-history Retry (no lost messages),
streaming (events, limits, clean-up, older browsers) and what reaches the screen (unsafe links, raw HTML).
Full browser tests (real Chrome, clicking through the pages) were run separately and are not part of
the repo yet.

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
| `VITE_DEV_API_TARGET` | Chat backend address Vite forwards `/api` to in development (without the `/api` part). Default `http://127.0.0.1:8001`. |
| `VITE_DEV_DOCS_API_TARGET` | Address of the Jarvis MCP server, which serves the document API (`/api/kb`, `/api/documents`, `/api/folders`). Default `http://127.0.0.1:8000`. |
| `VITE_ENABLE_GOOGLE_AUTH` | `true` shows "Continue with Google". Keep `false` until the backend supports it. |
| `VITE_ALLOWED_EMAIL_DOMAINS` | Comma-separated college email domains for signup. Empty = any email. |
| `VITE_ENABLE_GUEST_ACCESS` | Shows **Continue without signing in** on the login page (demo access, labelled as guest). Default: **on** for `npm run dev`, **off** for production builds. A demo deployment sets `true` explicitly. Only `true`/`false` count; anything else uses the default. |
| `VITE_AUTH_BACKEND` | Default `false`. Set `true` only when the backend has the sign-in endpoints (contract §4.4); the app then checks the session on page load. |
| `VITE_CHAT_STREAMING` | Default `false`. `true` once the backend streams answers (contract §4.3). |
| `VITE_CHAT_SERVER_HISTORY` | Default `false`. `true` once the backend can list conversations and return their messages (§4.2). |
| `VITE_CHAT_CANCEL` | Default `false`. `true` once the backend accepts `client_message_id` and the cancel endpoint (§4.5). |

The last four describe what the **backend** can do. Turning one on before the backend supports it only produces errors.
What each needs from the backend is in `docs/backend-handoff.md`.

## Folder structure

```
src/
  app/            app-wide setup — router.tsx lists every page address
  pages/          one file per screen (Login, Signup, Chat, Documents, 404)
  features/
    auth/         everything about signing in: forms, checks, API calls, data types
    chat/         the chat: API calls, saved chats (store), tool-call parsing, components
    documents/    the Documents page (knowledge base)
  dev/            development-only pages (never in production builds)
  components/ui/  reusable building blocks (Button, TextField, PasswordField, Alert, Logo, and shadcn/ui dialog,
                  dropdown-menu, progress, sheet)
  lib/            shared helpers: settings (env), Axios client (http), error messages (errors)
  styles/         Tailwind setup and the design tokens (colours, fonts)
```

Each feature keeps its own screens, logic and API calls together, so chat lives in `features/chat/`
without touching auth or documents.

## How it talks to the backend

- Normal requests use the Axios client in `src/lib/http.ts`, with cookies included.
- The session is expected to be an **httpOnly cookie** set by the backend (the browser can't read it,
  which protects it from malicious scripts). No tokens are stored in the browser.
- In development, Vite forwards `/api/...` to `VITE_DEV_API_TARGET` **without** the `/api` part
  (`/api/sessions` → `/sessions`), because the chat backend's routes have no prefix. The document routes
  (`/api/kb`, `/api/documents`, `/api/folders`) go to `VITE_DEV_DOCS_API_TARGET` unchanged.
- Endpoints and data shapes are in `docs/api-contract.md` (for agreement with the backend team).

## Sign-in and guest access

- **Login is the home page.** Login and Signup send real requests; until the backend has sign-in (§4.4) they
  show an honest error. Only an answer with `{ "user": … }` signs someone in; nothing is faked.
- **Continue without signing in** (login page) opens the chat as a **guest**: labelled "Guest · Not signed in"
  in the sidebar, never treated as signed in, chats saved in this browser only. The sidebar's **Sign in** button
  ends guest mode.
- **`/chat` is protected:** without a signed-in person or a guest, it sends you to the login page and back
  afterwards.
- With `VITE_AUTH_BACKEND=true` (once the backend is ready): the session is checked on page load
  ("Checking your sign-in…"), the sidebar shows your name and email with **Sign out**, a `401` from the backend
  ends the session ("Your session ended"), and signing in or out in one tab updates the others.
- **Each person's chats are separate** in the browser (`jarvis-chat:guest`, `jarvis-chat:user:<id>`).
  Chats saved by the earlier Stage 2 build move to the guest list once (combined, never overwritten).
- **Shared computers (team decision pending):** saved chats **stay in this browser's storage after sign-out**.
  Signing out clears them from the screen and memory, and the next person who signs in sees only their own
  chats, but the saved copy stays under the previous person's key so it is there when they come back. On a
  shared computer, anyone using the same browser profile could read that copy (for example with the browser's
  developer tools). The app does **not** delete it automatically: whether to add a privacy option (wipe on
  sign-out, or a "Clear chats saved in this browser" button) is a product decision for the team (question 8
  in `docs/api-contract.md`). Until then, people on shared computers should use a private window or their own
  browser profile.
- **Request-forgery protection:** every request that changes something carries `X-Jarvis-Request: 1`. The
  backend still has to check it (see `docs/backend-handoff.md` §2.6).

Code: `src/features/auth/` (`session.ts` = who is signed in; `components/RequireAccess.tsx`, `GuestAccess.tsx`,
`SessionNotice.tsx`, `AccountPanel.tsx`).

## Chat page (`/chat`)

Type a message and press **Enter** (Shift+Enter adds a new line). The first message creates a conversation on the
server; Jarvis's answer appears as formatted text (headings, lists, tables, code, links).

- **Waiting:** "Jarvis is working… 12 s". The backend sends the answer only when it is completely ready, so
  there is no live typing. The app waits up to 3 minutes.
- **Stop** only stops the app waiting. The server has no way to cancel, so Jarvis may still finish and save the
  answer; that answer can't be shown here. **Retry** sends the message again.
- **Errors** are explained in plain words with **Retry**. If the server no longer has a conversation (404), that
  chat is locked and **Start a new chat with this message** carries the message over.
- **Chats are saved in this browser only** (localStorage), because the backend can't list or reload
  conversations yet. Another browser or device won't see them, and clearing browser data removes them.
  **⋯ → Remove from this browser** deletes only the local copy (it asks first; nothing changes on the server).
  If two tabs are open, the last one to change wins.
- **Example prompts** on a new chat (web search, documents, a sum) only fill in the message box.
- **Tool-call indicator:** a collapsible "Used 2 tools" panel above an answer, showing each tool's name, input,
  status, result, sources and errors. It appears **only when the backend reports tool calls**, which today's
  backend does not do yet (proposal in `docs/api-contract.md` §4.1). Until then it never appears — the app never
  guesses or invents tool activity. With streaming (§4.3) each tool shows **Running** live, then its result.
- **Several tabs** share the chat list live; each tab keeps its own open chat.
- **Ready for backend features (off until the backend has them):** streaming answers, chat history from the server
  (recovers answers after a reload, and Retry checks the server before sending again), and a real Stop
  (cancel on the server, same message id on Retry). See Settings above.
- **Loading:** the chat and documents pages download only when first opened, keeping the first download small.

Code: `src/features/chat/` (`api.ts`, `store.ts`, `toolCalls.ts`, `types.ts`, `components/`) and
`src/pages/ChatPage.tsx`.

### Design preview (development only)

`npm run dev`, then open <http://localhost:5173/dev/tool-indicator> to see the tool-call indicator in every state
(completed, several tools, failed, running, unknown tool). Every part of that page is labelled
**"Design preview — sample data, not real tool runs"**. The route exists only in development: production builds
(`npm run build`) contain neither the page nor its sample data (`src/dev/`).

## Documents page (`/documents`)

> **Note for the Documents owner (authorization concern, not changed here):** `/documents` (upload, rename,
> move, delete) is not behind `RequireAccess`, so the page opens without sign-in or guest access. It was left
> unchanged on purpose because it is another owner's module. Wrapping it in `RequireAccess` in
> `src/app/router.tsx` is a one-line frontend change once the owner agrees, but that only hides the page: it is
> not security. The real protection has to be on the server: the document API (MCP server, `mcp/rag/api.py`)
> today checks only the `X-Jarvis-Request` header, with no sign-in and no permissions, so anyone who can reach
> it can read, upload, rename and delete documents. Once sign-in exists, every document request must check
> who is signed in and whether their role allows that action (for example: who may upload or delete, and
> whose documents a person may read). See `docs/backend-handoff.md` §2.7.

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
