# Backend handoff — Core Chat & Authentication

**To:** Konda Lokesh (backend) **From:** Core Chat & Authentication (frontend) **Date:** 21 Dec 2026
**Backend checked:** `main` at `b7e3fa9` (re-checked 21 Dec 2026; `WebTeam` at `52b81ab` has no `backend/` folder) — routes `POST /sessions` and `POST /sessions/{session_id}/messages` only; no auth, no tool data in answers, no streaming, no history, no cancel, no CORS, no request-forgery check.
**Full detail:** `docs/api-contract.md` (section numbers below refer to it).

Everything below marked **PROPOSED** needs your approval. Nothing on the backend has been changed by the frontend team. The frontend side of each proposal is already built behind a setting that stays **off** until you confirm the endpoint exists, so the app keeps working with today's backend in the meantime.

### Status at a glance

| Feature | Frontend | Backend | Setting (off until the backend is ready) |
|---|---|---|---|
| Send a message, get the whole answer | Done, tested with the real backend code | Exists | — |
| Tool-call panel (names, inputs, status, duration, result, sources) | Done; shows nothing until real data arrives | **Missing:** `tool_calls` in the answer (§2.1) | none needed |
| Sign-in, sign-up, sign-out, session check | Done (forms, protected chat, account panel, other tabs) | **Missing:** `/auth/*` routes and cookie (§2.2) | `VITE_AUTH_BACKEND` |
| Chats kept on the server | Done, tested against a stand-in server | **Missing:** list and load routes (§2.3) | `VITE_CHAT_SERVER_HISTORY` |
| Live (streamed) answers | Done, tested against a stand-in server | **Missing:** stream route (§2.4) | `VITE_CHAT_STREAMING` |
| Stop on the server, safe Retry | Done, tested against a stand-in server | **Missing:** `client_message_id` + cancel route (§2.5) | `VITE_CHAT_CANCEL` |
| Request-forgery protection | Done: header sent on every change | **Missing:** checks (§2.6) | — |
| Document permissions | Not in this module | **Missing** on the MCP document API (§2.7) | — |

### Backend task list (in order)

1. §2.1 Add `tool_calls` to `POST /sessions/{id}/messages` answers.
2. §2.2 Sign-in: `POST /auth/signup`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, httpOnly cookie; `/sessions…` only for the owner.
3. §2.6 Request-forgery checks, as soon as the cookie exists.
4. §2.3 `GET /sessions`, `GET /sessions/{id}/messages`.
5. §2.4 `POST /sessions/{id}/messages/stream` (Server-Sent Events).
6. §2.5 `client_message_id`, safe repeats, cancel route.
7. §2.7 (with the document API owner) sign-in and permission checks on every document route.
8. §3 Deployment: one origin with an `/api` reverse proxy (or exact-origin CORS with credentials).

---

## 1. What works today (no backend change needed)

| Endpoint | Used for |
|---|---|
| `POST /sessions` → `{ "session_id" }` | First message of a new chat |
| `POST /sessions/{id}/messages` `{ "message" }` → `{ "session_id", "answer" }` | Every message (waits up to 180 s) |

Verified end to end with the real backend code (unchanged) on 20–21 Dec: sending, session reuse, tool run inside the agent, real `404`, `500` and backend-down handling.

---

## 2. Requests, in priority order

### 2.1 Tool calls in the answer — PROPOSED §4.1 (highest priority, smallest change)

Add an optional `tool_calls` list to the existing `POST /sessions/{id}/messages` response:

```json
{
  "session_id": "…",
  "answer": "…",
  "tool_calls": [
    { "id": "call_abc123", "name": "web_search", "arguments": { "query": "…" },
      "status": "completed", "summary": "5 results",
      "sources": [{ "title": "…", "url": "https://…" }], "error": null, "duration_ms": 2310 }
  ]
}
```

- One entry per executed tool, in order. `status` is `completed` or `failed`. `summary` ≤ 200 chars. `sources` http(s) only. Never the full tool output.
- Unlocks: the tool-call panel in the real chat. **No frontend setting needed** — it shows as soon as the field arrives.
- Where: `AgentEngine.run` / `execute_tool` already have `call.id`, name, arguments and the MCP result.

### 2.2 Authentication — PROPOSED §4.4

Session = httpOnly cookie (`HttpOnly; Secure; SameSite=Lax`). The frontend never sees a token.

| Endpoint | Request | Success | Errors |
|---|---|---|---|
| `POST /auth/signup` | `{ "name", "email", "password" }` | `201 { "user": { "id", "name", "email" } }` + cookie | `409` email taken · `422` invalid |
| `POST /auth/login` | `{ "email", "password" }` | `200 { "user": {…} }` + cookie | `401` wrong credentials · `429` too many attempts |
| `POST /auth/logout` | — | `204`, cookie cleared | `401` if already signed out (treated as success) |
| `GET /auth/me` | — | `200 { "user": {…} }` | `401` not signed in |
| `GET /auth/google` (only if approved) | — | `302` to Google and back | — |

- Validation the backend must repeat: name 2–80 chars, valid email, password 8–128 chars, optional allowed domains (e.g. `nitandhra.ac.in`).
- After auth: `/sessions…` only for the owner (another person's session → `404`). Any `401` = not signed in.
- **Decision needed:** may guests (not signed in) still chat? If not, `/sessions` returns `401` for them and the frontend tells them to sign in.
- Frontend setting to turn on: `VITE_AUTH_BACKEND=true` (and later `VITE_ENABLE_GUEST_ACCESS=false` if guests are dropped).

### 2.3 Server-side chat history — PROPOSED §4.2

| Endpoint | Success | Errors |
|---|---|---|
| `GET /sessions` | `200 [ { "session_id", "title" (or null), "created_at", "updated_at" } ]`, newest first | `401` |
| `GET /sessions/{id}/messages` | `200 [ { "role": "user" \| "assistant", "content", "tool_calls"?, "created_at", "client_message_id"? } ]` | `404` unknown/other person's session |
| `DELETE /sessions/{id}` (optional) | `204` | `404` |

- Only user messages and final answers; no system prompt, no intermediate tool messages (fold them into `tool_calls`). ISO-8601 times.
- Also fixes: answers lost after a page reload, and duplicate messages after Retry (the frontend checks the server before resending).
- Frontend setting: `VITE_CHAT_SERVER_HISTORY=true`.

### 2.4 Streaming — PROPOSED §4.3

`POST /sessions/{id}/messages/stream`, same body as §2.2 (+ `client_message_id`), response `text/event-stream`:

| Event | `data` |
|---|---|
| `tool_call.started` | `{ "id", "name", "arguments" }` |
| `tool_call.finished` | `{ "id", "status", "summary", "sources", "error", "duration_ms" }` |
| `answer.delta` | `{ "text" }` |
| `done` | `{ "session_id", "answer", "tool_calls" }` (same as §2.1) |
| `error` | `{ "message" }` |

- Send `: ping` comments every ~15 s during long tool runs (the frontend gives up after 180 s of silence). Disable proxy buffering.
- Ending without `done`/`error` is shown as "cut off". HTTP errors before streaming use normal status codes.
- If the client disconnects, stop the agent loop (this is cancellation for streaming).
- Frontend setting: `VITE_CHAT_STREAMING=true`.

### 2.5 Cancellation and safe retries — PROPOSED §4.5

- Request body gains `"client_message_id": "<uuid from the browser>"` (on both message endpoints). Retry sends the same id.
- Same id already finished in that session → return the stored answer, don't run again. A cancelled id sent again → run fresh.
- `POST /sessions/{id}/messages/{client_message_id}/cancel` → `202` (also when already finished) · `404` unknown session. Stop the agent loop for that message; don't save an answer for it.
- Frontend setting: `VITE_CHAT_CANCEL=true`.

---

### 2.6 Request-forgery (CSRF) protection — PROPOSED, needed as soon as sign-in uses cookies

With a session cookie, the browser sends the cookie automatically, also on requests started by another website. The backend must reject such forged requests. Nothing below exists on the chat backend today; it is a request.

What the frontend already does (implemented, `frontend/src/lib/http.ts` and the streaming request):

- Sends **`X-Jarvis-Request: 1`** on every request that changes something (POST, PUT, PATCH, DELETE), including the streaming request. A page on another site cannot add a custom header without a CORS preflight, which the backend can refuse. The Jarvis MCP server already requires this exact header for document changes (`mcp/rag/api.py`), so both servers can use the same rule.
- Sends cookies only to its own API (`withCredentials` / `credentials: 'include'`).

What the backend should do (please confirm or propose an alternative):

1. **Cookie:** `HttpOnly; Secure; SameSite=Lax` (or `Strict`), path `/`, no `Domain` wider than needed.
2. **Header check:** reject state-changing requests (`POST /sessions`, `POST /sessions/{id}/messages[/stream]`, `…/cancel`, `DELETE /sessions/{id}`, `POST /auth/login|signup|logout`) that lack `X-Jarvis-Request: 1` → `403`.
3. **Origin check:** for those requests, if an `Origin` header is present it must be the app's own origin (or an allow-list) → otherwise `403`. Fall back to `Referer` when `Origin` is missing.
4. **JSON only:** keep requiring `Content-Type: application/json` on JSON endpoints (FastAPI already rejects other content types for JSON bodies).
5. **CORS:** none needed for same-origin deployment. If cross-origin is unavoidable: exact origin, `allow_credentials=True`, never `*`, and allow the `X-Jarvis-Request` header.
6. **Login itself** is a state-changing request too (login CSRF): same checks.

GET requests must not change anything (they don't today), so they need no token.

### 2.7 Document API permissions — for the document API owner (MCP server), copied to backend

The Documents page talks to the MCP server's document API (`mcp/rag/api.py`). Checked on `main` at `b7e3fa9`:
write routes (`POST /api/documents`, `PATCH`/`DELETE /api/documents/{id}`, `/api/folders…`) only require the
`x-jarvis-request: 1` header, and read routes (`GET /api/kb`, `/api/documents/{id}/file`, `/content`) require
nothing. There is no sign-in and no permission check, so anyone who can reach the server can read, upload,
rename and delete documents. The frontend `/documents` page is also not behind `RequireAccess` (README,
"Documents page"); adding it there is a one-line change for the Documents owner, but it only hides the page.

Needed once sign-in exists: every document route checks the signed-in user (same cookie as §2.2, `401` if
none) and their role or permissions for that action (`403` if not allowed), e.g. who may upload, rename or
delete, and whose documents a person may read. This needs a product decision on roles (question 8 below).

## 3. Errors and deployment (§5, §6)

- Keep FastAPI's default errors (`{"detail": …}`); a JSON `500` instead of plain text is nicer. Suggest a max message length (e.g. 8,000 chars → `422`).
- Guest access ("Continue without signing in") is **off by default in production builds**. A demo deployment turns it on with `VITE_ENABLE_GUEST_ACCESS=true` at build time. It is only a frontend convenience: the backend decides who may chat (question 4 below).
- Production: serve frontend and API from one origin, reverse proxy `/api/*` → backend **with `/api` removed** (the backend has no `/api` prefix). Otherwise CORS with the exact origin and `allow_credentials=True`. Allow ≥ 180 s for the non-streaming endpoint.

---

## 4. How the frontend was tested for each proposal

| Proposal | Tested with | Result |
|---|---|---|
| §4.1 tool calls | Answers supplied inside the test browser in the proposed shape | Panel shows only valid entries; malformed/unsafe dropped |
| §4.4 auth | Proposed responses supplied inside the test browser (`VITE_AUTH_BACKEND=true`) | Session check, protected chat, login/signup, sign-out (incl. failure), expiry, other tabs, per-person chats |
| §4.2, §4.3, §4.5 | A stand-in HTTP server implementing these proposals, through the real dev proxy | Live text + running tools, error/cut-off/404, cancel + same id on Retry, history list/load, reload recovery without resending, two tabs |

None of this was run against a real backend implementation of the proposals, because none exists yet. When an endpoint lands, turn on its setting in `frontend/.env.local` and the frontend team will re-run the checks against the real backend.

## 5. Questions

1. OK to start with §2.1 (tool calls)? It needs no frontend change.
2. Event names and fields in §2.4 — any changes you'd prefer?
3. Who owns auth, and is Google sign-in in scope?
4. Guests after auth: allowed or `401`?
5. Should a failing tool be reported as `failed` in `tool_calls` instead of failing the whole request with `500`?
6. Maximum message length?
7. Request-forgery protection (§2.6): OK with the `X-Jarvis-Request` header + Origin check, or do you prefer CSRF tokens?
8. Documents (§2.7): who owns permissions for the document API, and which roles exist (e.g. everyone reads, only admins upload/delete)?
