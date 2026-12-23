# Jarvis 2.0 — Frontend ↔ Backend API Contract

**Owner (frontend):** Core Chat & Authentication module
**For review by (backend):** Konda Lokesh
**Status:** Draft v3 — 21 Dec 2026 (proposals still need backend approval; see `docs/backend-handoff.md`)
**Verified against:** `backend/` and `mcp/server.py` on `main` at `b7e3fa9` (re-checked 21 Dec 2026). The backend code is unchanged since `97f3c3e` (14 Dec 2026). The knowledge base routes were checked on `WebTeam` at `52b81ab` (PR #8).

This document has two parts:

1. **What exists today** — the real endpoints, described exactly as the current backend code behaves. The Stage 2 chat UI uses only these.
2. **Proposed additions** — what the frontend needs next, in priority order. Every addition is optional and backward-compatible: the frontend keeps working with today's backend.

The frontend side of every proposal is **already built**, behind a setting that stays off until the backend has the feature (`VITE_AUTH_BACKEND`, `VITE_CHAT_STREAMING`, `VITE_CHAT_SERVER_HISTORY`, `VITE_CHAT_CANCEL`; §4.1 needs no setting). It was tested against a stand-in server that implements these proposals, not against the real backend.

Legend: ✅ exists and verified in code · 🟡 proposed (not implemented on the backend; frontend ready behind a setting)

---

## 1. Conventions

| Topic | Today | Notes |
|---|---|---|
| Backend address (dev) | `http://127.0.0.1:8001` | From the root `Readme.md` (`uvicorn backend.main:app --port 8001`). |
| Path prefix | Routes have **no** `/api` prefix | The frontend calls `/api/...`; in development Vite forwards `/api/x` → `http://127.0.0.1:8001/x` (strips `/api`, see `frontend/vite.config.ts`). No backend change needed. |
| Knowledge base API (PR #8) | Served by the **MCP server** (`http://127.0.0.1:8000`), not the chat backend | Its routes keep their `/api` prefix (`/api/kb`, `/api/documents`, `/api/folders`). Vite forwards these three unchanged to `VITE_DEV_DOCS_API_TARGET`; they are matched before the chat backend's `/api` entry. The MCP server also has `/api/ask` and `/api/search`; the frontend does not use them, so they are not forwarded to it. |
| Format | JSON (`Content-Type: application/json`) | |
| Errors | FastAPI defaults: `{"detail": "..."}` or, for validation (422), `{"detail": [ ... ]}` | The frontend reads both. See §5. |
| CORS | Not configured | Fine in development (same origin through the Vite proxy). For deployment see §6. |
| Auth | **None** | Checked on 20 Dec 2026: the backend has no `/auth/...` routes and no user, login or password code. See §4.4. |
| MCP tools the agent can use | `add`, `run_code`, `web_search`, `search_documents`, `ask_documents` | Registered in `mcp/server.py`. The client is never told which ones ran (see §2.2 and §4.1). |

---

## 2. Existing endpoints ✅

### 2.1 `POST /sessions` — start a conversation ✅

Creates a new conversation and returns its id.

- **Request body:** none
- **200 response:**

```json
{ "session_id": "11345a7d-7b76-4773-9dbe-8ed5f377e95d" }
```

- **Errors:** `500` (plain-text body `Internal Server Error`) if the database is unavailable.
- **Frontend use:** called when the user sends the first message of a new chat.

### 2.2 `POST /sessions/{session_id}/messages` — send a message ✅

Sends one user message. The backend loads earlier messages for the session, runs the agent (LLM + MCP tools, up to 5 rounds), stores all new messages, and returns only the final answer.

- **Request body:**

```json
{ "message": "Search the web and explain the key specifications of the ESP32." }
```

`message` must be at least 1 character (`Field(min_length=1)`). There is no maximum.

- **200 response:**

```json
{
  "session_id": "11345a7d-7b76-4773-9dbe-8ed5f377e95d",
  "answer": "The ESP32 series features Wi-Fi and Bluetooth ..."
}
```

- **Errors (as implemented):**

| Status | Body | When |
|---|---|---|
| `404` | `{"detail": "Session not found"}` | Unknown `session_id` (e.g. the SQLite file was reset). |
| `422` | `{"detail": [{"type": "string_too_short", "loc": ["body","message"], "msg": "...", "input": ""}]}` | Empty or missing `message`. |
| `500` | plain text `Internal Server Error` | Ollama or the MCP server is down, a tool raises, the agent hits `max_rounds` (`RuntimeError("Maximum rounds reached")`), or the model returns no text content. |

- **Behaviour notes:**
  - **Blocking.** The response arrives only when the whole agent loop finishes. With a local model plus web search this can take well over a minute. The frontend waits up to **180 s** and offers a **Stop** button.
  - **Stop does not cancel anything on the server.** There is no cancel endpoint. Stop only ends the browser's wait: the backend keeps working, and its answer is still saved to the session history, so the next message in that conversation will see it. The frontend says this in plain words next to the stopped message.
  - **History is server-side.** The client sends only the new message; the backend appends it to the stored history.
  - **Tool calls are invisible to the client.** They are executed and saved in the `messages` table (assistant `tool_calls` + `role: "tool"` results) but are **not** returned. See §4.1.
  - **No ownership check.** Anyone who knows a `session_id` can post to it. See §4.4.

### 2.3 What the Stage 2 frontend does with only these two endpoints

| Feature | How |
|---|---|
| New chat | Local "empty" chat; `POST /sessions` on first send. |
| Send / receive | `POST /sessions/{id}/messages`; shows the `answer` as Markdown. |
| Waiting state | "Jarvis is working… 12 s" with elapsed time. No fake typing, no invented tool names. Waits up to 180 s, then explains that Jarvis may still be working on the server. |
| Stop | Cancels the browser's request only and says so: "This only stops the app waiting: Jarvis may still finish on the server…". Retry sends the message again. |
| Page reloaded while waiting | The answer can't be fetched afterwards (no `GET /sessions/{id}/messages`), so the message is marked as interrupted, with Retry. |
| Conversation sidebar | Stored **in the browser only**, labelled as such, because the backend cannot list or reload conversations (see §4.2). One list per person: `jarvis-chat:guest` and `jarvis-chat:user:<id>` (localStorage); the open chat is remembered per tab (sessionStorage). "Remove from this browser" deletes only the local copy; nothing is sent to the server. |
| Several tabs | Tabs share the chat list live (storage events). A tab never overwrites a chat it is still waiting on with another tab's copy. |
| Who can chat | A signed-in person, or a guest who chose "Continue without signing in" on the login page (labelled "Guest · Not signed in"). Guests are never treated as authenticated. |
| Lost session | On `404` from `POST /sessions/{id}/messages`: explains the conversation no longer exists on the server, locks that chat, and offers a new chat pre-filled with the unanswered message. |
| Tool-call indicator | Built and ready, but **hidden** — today's response contains no tool data. It appears automatically once §4.1 is implemented. The frontend never guesses tool use from the answer text, and never invents tool names, inputs, results or statuses. |

---

## 3. Data shapes used by the frontend

```ts
type ToolCallStatus = 'running' | 'completed' | 'failed'

interface ToolCall {
  id: string                          // the LLM's tool_call id, e.g. "call_abc123"
  name: string                        // MCP tool name: "add" | "run_code" | "web_search" | "search_documents" | "ask_documents" (unknown names are shown as-is)
  arguments: Record<string, unknown>  // parsed JSON arguments the model sent
  status: ToolCallStatus              // 'running' only ever comes from streaming (§4.3)
  summary?: string                    // short human-readable result, e.g. "5 results"
  sources?: { title: string; url: string }[]  // for tools that return links
  error?: string                      // short reason when status = 'failed'
  duration_ms?: number
}
```

---

## 4. Proposed additions 🟡 (priority order)

### 4.1 Return tool activity with each answer 🟡 — **highest priority**

Add an **optional** `tool_calls` array to the existing `POST /sessions/{id}/messages` response. Clients that ignore it keep working.

```json
{
  "session_id": "11345a7d-...",
  "answer": "The ESP32 ... Source: https://www.espressif.com/...",
  "tool_calls": [
    {
      "id": "call_abc123",
      "name": "web_search",
      "arguments": { "query": "ESP32 datasheet specifications" },
      "status": "completed",
      "summary": "5 results",
      "sources": [
        { "title": "ESP32 Series Datasheet", "url": "https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf" }
      ],
      "error": null,
      "duration_ms": 2310
    }
  ]
}
```

Rules:

- One entry per tool the agent actually executed, **in execution order**, across all rounds. Empty array (or field omitted) when no tool ran.
- `status`: `"completed"` or `"failed"` (never `"running"` in a non-streaming response).
- `failed` when the MCP call raises, the MCP result is an error, or the tool's own structured result reports an error (e.g. `web_search` returns `"error": "provider_unavailable"`). Ideally a failing tool should **not** turn the whole request into a 500 — the model can still answer.
- Suggested `summary` per tool: `web_search` → `"5 results"`; `search_documents` → `"4 passages from 2 documents"`; `ask_documents` → `"Answered from 3 passages"`; `add` → the result, e.g. `"= 42"`. For the document tools, `sources` can stay empty (no public URL); the summary is enough.
- Keep `summary` short (≤ 200 chars). **Do not** send full tool output such as `web_search`'s `cleaned_text` — it is large and untrusted.
- `sources` only `http`/`https` URLs. The frontend renders everything as plain text and only links `http(s)` URLs.

Implementation hint (backend's call): `AgentEngine.execute_tool` already has `call.id`, `call.function.name`, the parsed `arguments` and the MCP `result`; collecting a small record per call in `AgentEngine.run` and returning it alongside `answer` is enough. For `web_search`, `summary` can be `"{len(results)} results"` and `sources` the `title`/`url` pairs.

### 4.2 List and reload conversations 🟡

Lets the sidebar work across devices and replaces browser-only storage.

**`GET /sessions`** → `200`

```json
[
  { "session_id": "11345a7d-...", "title": "ESP32 specifications", "created_at": "2026-12-17T10:02:11Z", "updated_at": "2026-12-17T10:05:40Z" }
]
```

Newest first. `title` may be `null` (frontend falls back to the first user message).

**`GET /sessions/{session_id}/messages`** → `200`

```json
[
  { "role": "user", "content": "Search the web ...", "created_at": "2026-12-17T10:02:11Z" },
  { "role": "assistant", "content": "The ESP32 ...", "tool_calls": [ /* same shape as §4.1 */ ], "created_at": "2026-12-17T10:02:59Z" }
]
```

Only user and final assistant messages. Exclude the system prompt, intermediate assistant tool-call messages and raw `role: "tool"` results (fold them into `tool_calls` instead). `404` if the session does not exist.

Optional: **`DELETE /sessions/{session_id}`** → `204`.

Once auth exists, both routes return only the signed-in person's sessions (another person's session → `404`).

**Frontend, built behind `VITE_CHAT_SERVER_HISTORY=true`:** adds server conversations missing from the sidebar; loads a conversation's messages when it is opened; after a reload or Stop, fetches the missing answer instead of resending; **Retry** checks the server for an answer before sending again (prevents duplicates). The server's copy replaces the browser's copy of a conversation.

### 4.3 Streaming responses 🟡

Enables live answer text and a real **running** state for tools.

**`POST /sessions/{session_id}/messages/stream`** — same request body as §2.2 (plus `client_message_id` once §4.5 is agreed). Response `Content-Type: text/event-stream` (Server-Sent Events over a POST; the frontend reads it with `fetch` + `ReadableStream`, not `EventSource`).

| Event | `data` (JSON) | Meaning |
|---|---|---|
| `tool_call.started` | `{ "id", "name", "arguments" }` | A tool began running → indicator shows *running*. |
| `tool_call.finished` | `{ "id", "status", "summary", "sources", "error", "duration_ms" }` | That tool finished → *completed* / *failed*. |
| `answer.delta` | `{ "text": "next piece of the answer" }` | Append to the answer. |
| `done` | `{ "session_id", "answer", "tool_calls" }` | Final, complete result (same shape as §4.1). |
| `error` | `{ "message": "..." }` | Fatal error; stream ends. |

Example:

```
event: tool_call.started
data: {"id":"call_abc123","name":"web_search","arguments":{"query":"ESP32 datasheet"}}

event: tool_call.finished
data: {"id":"call_abc123","status":"completed","summary":"5 results","sources":[...],"error":null,"duration_ms":2310}

event: answer.delta
data: {"text":"The ESP32 "}

event: done
data: {"session_id":"11345a7d-...","answer":"The ESP32 ...","tool_calls":[...]}
```

The non-streaming endpoint (§2.2 + §4.1) should keep working.

Details the frontend relies on:

- `tool_call.finished` repeats `id`; `name`/`arguments` may be omitted there (taken from `started`).
- Keep-alive comment lines (`: ping`) are fine and recommended every ~15 s during long tool runs: the frontend gives up after **180 s with no data at all**.
- A stream that ends without `done` or `error` is shown as "The answer was cut off".
- HTTP errors before the stream starts use the normal status codes (§5), e.g. `404` for an unknown session.
- If the browser disconnects, the server should stop the agent loop (that is the cancel mechanism for streaming), or at least must not mind the closed connection.

**Frontend, built behind `VITE_CHAT_STREAMING=true`:** answer text appears as it arrives; each tool shows *running* → *completed*/*failed* live in the tool panel; the final `done` replaces the draft.

### 4.4 Authentication 🟡

**None of these exist today** (verified on `main` at `b7e3fa9`). The Stage 1 Login and Signup screens already call `POST /auth/login` and `POST /auth/signup` (as `/api/auth/...` through the proxy). Until the backend adds them, the forms show an error — "Can't reach the Jarvis server" when the backend is off, "The server does not support this yet" (404) when it is running. Nothing is faked, and Stage 2 does not change the sign-in screens.

Session = **httpOnly cookie** set by the backend (`HttpOnly; Secure; SameSite=Lax`). The frontend never stores tokens.

**Request-forgery protection (proposed, see `docs/backend-handoff.md` §2.6):** the frontend already sends `X-Jarvis-Request: 1` on every state-changing request (as the MCP document API requires). The backend should reject state-changing requests without it, and check `Origin` against the app's own origin.

| Endpoint | Request | Success | Errors |
|---|---|---|---|
| `POST /auth/signup` | `{ "name", "email", "password" }` | `201 { "user": { "id", "name", "email" } }` + `Set-Cookie` | `409` email already registered · `422` invalid fields |
| `POST /auth/login` | `{ "email", "password" }` | `200 { "user": {...} }` + `Set-Cookie` | `401` wrong email or password · `429` too many attempts |
| `POST /auth/logout` | — | `204` (cookie cleared) | — |
| `GET /auth/me` | — | `200 { "user": {...} }` | `401` not signed in |
| `GET /auth/google` | — | `302` redirect to Google, back to the app after sign-in | — (only if Google sign-in is approved) |

Frontend validation (the backend must repeat it): name 2–80 characters; valid email; password 8–128 characters; optional allowed email domains (e.g. `nitandhra.ac.in`).

Once auth exists, sessions should belong to a user: every `/sessions...` call requires a signed-in user and returns `404` (or `403`) for another user's session.

`user.id` may be a string or a number (the frontend stores it as text). Any `401` from any endpoint means "not signed in / session over".

**Frontend, built:**

- Login and signup call the endpoints above and only treat the person as signed in when the answer contains `{ "user": { "id", "name", "email" } }` (anything else is shown as an error).
- Behind `VITE_AUTH_BACKEND=true`: `GET /auth/me` on page load ("Checking your sign-in…"); `/chat` needs a signed-in person or a guest; **Sign out** calls `POST /auth/logout` (a failure keeps the person signed in and says so); a `401` from a chat request ends the session in the app ("Your session ended"); sign-in changes are followed in other tabs.
- **Guest access** (`VITE_ENABLE_GUEST_ACCESS`; on by default in development, **off by default in production builds**): "Continue without signing in" on the login page for demos. Guests are labelled, never authenticated, and get their own browser-only chat list. If the backend refuses guests (`401` on `/sessions`), the guest is told to sign in.
- Each person's chats are stored separately in the browser and cleared from memory on sign-out.

### 4.5 Cancel a running answer and safe retries 🟡

Today **Stop** only ends the browser's wait, and **Retry** after Stop/timeout/reload can make the backend answer the same message twice. Proposal:

- The frontend sends its own id for each message: `{ "message": "...", "client_message_id": "8b0e…-uuid" }` on §2.2 and §4.3. Retry sends the **same** id again.
- **Idempotency:** if the backend already finished a message with that id in that session, it returns the stored answer (same response shape) instead of running the agent again. If that id was cancelled, a resend runs it fresh.
- **`POST /sessions/{session_id}/messages/{client_message_id}/cancel`** → `202` (also `202` if it already finished — nothing to do) · `404` unknown session. The backend stops the agent loop for that message as soon as it can and does not save an answer for it.
- `GET /sessions/{id}/messages` (§4.2) may include `client_message_id` on user messages (optional; helps matching).

Today's backend ignores unknown request fields (Pydantic default), so sending `client_message_id` early would be harmless, but the frontend only sends it with `VITE_CHAT_CANCEL=true`.

**Frontend, built behind `VITE_CHAT_CANCEL=true`:** sends `client_message_id`; Stop calls the cancel endpoint and then says "Jarvis was asked to stop working on this message" (if the cancel call fails, the honest "only stops the app waiting" text stays); Retry reuses the id.

---

## 5. Errors

Recommended: keep FastAPI's defaults — no custom handler needed.

- Simple errors: `{"detail": "Session not found"}` with the right status (`401`, `403`, `404`, `409`, `429`).
- Validation: `422` with FastAPI's list; the frontend maps `loc: ["body", "<field>"]` to that form field.
- Unexpected failures: `500`. A short JSON `{"detail": "..."}` instead of plain text would help, e.g. `"The language model is not reachable"`.

The frontend also understands `{"error": {"code", "message", "fields"}}` (used by the Stage 1 code), so either style works.

How the frontend uses them (`frontend/src/lib/errors.ts`): it shows its own plain-English message for each status (FastAPI defaults such as `"Not Found"` are not written for people), keeps a `detail` sentence available to screens that need it, and turns a 422 list into per-field messages.

Message length: suggest a server-side maximum (e.g. 8,000 characters → `422`); the frontend will mirror it.

---

## 6. Deployment notes

- Simplest: serve the built frontend and the API from the **same origin**, with a reverse proxy (e.g. nginx) mapping `/api/*` → backend. No CORS needed, and auth cookies just work.
- If they must be on different origins: enable FastAPI `CORSMiddleware` for the exact frontend origin with `allow_credentials=True` (no `*`).
- Allow long requests at the proxy (≥ 180 s) for the non-streaming chat endpoint; for streaming, disable proxy buffering.

---

## 7. Questions for the backend team

1. Can §4.1 (`tool_calls` in the response) be added first? It is the smallest change and unlocks the tool-call indicator.
2. Is streaming (§4.3) planned, and would the event names above work for you?
3. Who owns authentication (§4.4), and is Google sign-in in scope?
4. Should a failing tool return `failed` in `tool_calls` instead of a `500` for the whole message?
5. Any preferred maximum message length?
6. Can §4.5 (`client_message_id`, idempotent retries, cancel endpoint) be added? Until then Stop only ends the browser's wait and Retry may duplicate a message in the server's history.
7. Should guests (no sign-in) still be allowed to chat once auth exists, or should `/sessions` return `401` for them?
8. Should a signed-in person's chats also stay cached in the browser after sign-out (current frontend behaviour, each person separately), or be wiped on sign-out? (Product decision; the frontend keeps them until the team decides. See README, "Shared computers".)
9. The knowledge base API (§1) has no sign-in or permission checks today, only the `x-jarvis-request` header. Who adds per-user and per-role checks once auth exists? (See `docs/backend-handoff.md` §2.7.)

---

## Change log

| Version | Date | Change |
|---|---|---|
| v1 (draft) | 2026-12-17 | First version: existing endpoints verified against `main` (`d2402fe`); proposals §4.1–4.4. |
| v2 (draft) | 2026-12-20 | Re-verified against `main` (`b7e3fa9`): backend unchanged, no auth routes. Added the knowledge base API (PR #8) and the four MCP tools, the Stop limitation, and question 6. §2.3 updated to match the built Stage 2 chat (timeout, Stop, reload, remove, lost session). |
| v3 (draft) | 2026-12-21 | Frontend side of §4.2–§4.5 built behind settings and tested against a stand-in server; §4.3 details; new §4.5 (cancel + safe retry); §4.4 frontend behaviour, guest access, per-person storage; questions 6–8. Backend still unchanged (`b7e3fa9`). |
| v3.1 (draft) | 2026-12-21 | Review fixes: `X-Jarvis-Request` header on state-changing requests + proposed backend CSRF rules; guest access off by default in production; Retry with server history never drops an unanswered question (matched by text and position, or `client_message_id`). |
| v3.2 (draft) | 2026-12-21 | Backend re-checked (`main` still `b7e3fa9`; `WebTeam` `52b81ab` has no backend). Question 9 (document API permissions). Retry with server history no longer resends after the check finds the chat gone (`404`) or sign-in required (`401`). |
