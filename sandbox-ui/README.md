# Sandbox UI

Run Python, C and C++ code, chat with Jarvis, and browse run history.

## Run with the real backend (from the jarvis-2.0 root, on Linux or WSL)
1. `python mcp/server.py` (port 8000)
2. `python -m uvicorn backend.main:app --port 8001`
3. `ollama serve` (needed for Chat only)
4. In this folder: `npm install`, then `npm run dev` and open http://localhost:5173

## Run without the backend
`npm run mock` in one terminal, `npm run dev` in another. Don't run the mock and FastAPI together (both use port 8001).

## Endpoints used
| Method | Path | Used by |
|---|---|---|
| POST | `/sandbox/run` | Run button |
| GET | `/sandbox/limits` | Limit inputs, availability check |
| GET | `/sandbox/logs?limit=50` | History view |
| POST | `/sessions` | Chat (first message) |
| POST | `/sessions/{id}/messages` | Chat |
