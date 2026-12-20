# Jarvis MCP web search

## Docker on Linux or WSL2

Run from the repository root with Docker Compose v2. On Windows, run these commands from a WSL2 distribution with Docker integration enabled.

```sh
export COMPOSE_DISABLE_ENV_FILE=1
export SEARXNG_SECRET="$(openssl rand -hex 32)"
docker compose -f mcp/docker-compose.yml up -d
docker compose -f mcp/docker-compose.yml logs mcp
```

After the MCP server reports startup, run the live check with the same exported variables. SearXNG stays on the Compose network and enables `html` and `json` responses. MCP binds to `0.0.0.0:8000` in its container and publishes Streamable HTTP at `http://127.0.0.1:8000/mcp` on the host.

```sh
docker compose -f mcp/docker-compose.yml exec mcp python eval_web_search.py --live http://127.0.0.1:8000/mcp
docker compose -f mcp/docker-compose.yml down
```

## Local Python

Use Python 3.12 or newer and install `mcp/requirements.txt` into your active environment. Set `SEARXNG_URL` to the base URL of an operator-controlled SearXNG instance with JSON enabled. Search queries go to that instance and can be forwarded to its upstream engines.

```sh
python -m pip install -r mcp/requirements.txt
export SEARXNG_URL=http://127.0.0.1:8080
python mcp/server.py
```

Locally, `MCP_HOST` and `MCP_PORT` default to `127.0.0.1` and `8000`. Set `WEB_SEARCH_PROVIDER=demo` for curated ESP32, DRV8833, Python, and JavaScript lookups. Fetching those pages still requires network access.

## MCP contract

`web_search` takes a trimmed string `query` of 1–300 characters and an optional integer `max_results` from 1 to 5, defaulting to 5.

```json
{"query":"ESP32 datasheet","max_results":5}
```

```json
{
  "query": "ESP32 datasheet",
  "results": [
    {
      "title": "ESP32 Series Datasheet",
      "url": "https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf",
      "cleaned_text": "<web_result source=\"https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf\">Electrical characteristics.</web_result>",
      "injection_flagged": false,
      "stripped_patterns": []
    }
  ],
  "error": null
}
```

`error` is null when any result supplies usable text. If none does, it contains a reason such as `no_results`, `provider_unavailable`, `injection_removed`, or comma-separated page failure codes. `stripped_patterns` contains stable rule IDs such as `system_prompt_override`. A visible match preserves the source title and URL and empties `cleaned_text`. A match in stripped HTML can leave the visible body usable. Treat all result fields as untrusted and cite only URLs paired with nonempty `cleaned_text`.

The top three hits are deep-fetched concurrently with a five-second budget per hit, including queueing and extraction. Later hits and recoverable fetch or extraction failures use screened SearXNG snippets when available. A security policy rejection drops the hit. Gzip and zlib-wrapped deflate responses are decoded within the 512 KiB HTML and 5 MiB PDF limits. Returned bodies share a 1,800-word budget. The in-process cache holds up to 64 usable responses for 20 minutes.

Deep fetches validate redirects and DNS addresses, and connect using the checked DNS response. Set `WEB_SEARCH_DENY_CIDRS` to a space-separated list of additional address ranges to block. HTML extraction removes boilerplate, comments, metadata, and common hidden CSS. PDF extraction reads text from the first 20 pages.

## Evaluation

```sh
python mcp/eval_web_search.py
python mcp/eval_web_search.py --cases mcp/web_search_cases.jsonl
python mcp/eval_web_search.py --live http://127.0.0.1:8000/mcp
```

The offline evaluator uses `web_search_cases.jsonl`. It runs HTML and PDF extraction and checks the response schema, rule IDs, compression, fallback, output budget, and address policy. Its JSON report includes injection recall and benign false positives, and it exits with status 1 if a check fails. Omitted `expected_route` defaults to `web_search`. Cases marked `local_rag` or `direct_llm` are counted as skipped.

`track2_web_search_eval.jsonl` is the dataset for the downstream routing and answer evaluator. Its `prompt` rows cover web, local retrieval, and direct answer routes. Current-release cases use the publisher's release information at evaluation time.

The live tier calls both `add` and `web_search` on the configured MCP endpoint and requires usable search text. To choose a different query, run `python mcp/client.py --endpoint http://127.0.0.1:8000/mcp --query "DRV8833 datasheet"`.

# Document knowledge base (RAG)

The same server hosts a document knowledge base. Open `http://127.0.0.1:8000/` to upload PDF, DOCX, PPTX and TXT files, organise them in folders, and ask questions. Each answer shows the document and page, slide, section or line range behind it.

```sh
python -m pip install -r mcp/requirements.txt
export ANTHROPIC_API_KEY=...        # optional, see below
python mcp/server.py                # UI at http://127.0.0.1:8000/, MCP at /mcp
```

## Pipeline

1. **Upload**: `POST /api/documents` streams the file to `JARVIS_DATA_DIR/files/`, checks its extension, signature and size, and queues it. The response returns at once; processing runs in the background.
2. **Extract** (`rag/extract.py`): PDF text per page (pypdf), PPTX text, tables and speaker notes per slide (python-pptx), DOCX per page when Word recorded page breaks in the file, otherwise per heading section (python-docx), and TXT in blocks of 80 lines. No page number is estimated.
3. **Chunk** (`rag/chunking.py`): about 1,000 characters with 180 characters of overlap, cut on paragraph or sentence boundaries. A chunk never crosses a page or slide, so it has exactly one location. Character offsets are kept for highlighting.
4. **Embed** (`rag/embeddings.py`): `BAAI/bge-small-en-v1.5` through fastembed (ONNX on CPU, no API key, downloads about 70 MB into `JARVIS_DATA_DIR/models` on first use). If that fails, a hashed bag-of-words embedder is used instead.
5. **Store** (`rag/store.py`): SQLite holds folders, documents, page and slide text, chunks and embeddings. Search runs as cosine similarity over an in-memory numpy matrix that is rebuilt only when the index changes.
6. **Answer** (`rag/answer.py`): the question is embedded and the top 6 chunks above a relevance floor are kept. Claude (`JARVIS_LLM_MODEL`, default `claude-opus-5-5`) receives them as numbered excerpts and must return JSON with `answerable`, an answer carrying `[n]` markers, and a verbatim quote per cited excerpt.

## Citations

The model can only point at excerpt numbers. The server drops any number that wasn't retrieved, renumbers the rest, and builds each source from the stored chunk: document, page or slide, and character offsets. A quote is used for highlighting only when it is found in the chunk text; otherwise the whole chunk is highlighted. If nothing passes the relevance floor, or the model reports that the excerpts don't answer the question, the answer has no sources. Clicking a source opens the viewer at the cited page or slide with the passage highlighted. For PDFs, "Open at page N" opens the original at `#page=N`.

Without Anthropic credentials, `/api/ask` returns the closest passages with their locations, labelled as passages rather than an answer.

## HTTP API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/kb` | Folders, documents, statistics, configuration |
| POST | `/api/documents` | Multipart upload (`file`, optional `folder_id`) |
| GET/PATCH/DELETE | `/api/documents/{id}` | Read, rename or move (`name`, `folder_id`), delete |
| POST | `/api/documents/{id}/cancel` | Cancel processing |
| GET | `/api/documents/{id}/file` | Original file (`?download=1` to force a download) |
| GET | `/api/documents/{id}/content` | Extracted text per page, slide, section or line block |
| POST | `/api/folders`, PATCH/DELETE `/api/folders/{id}` | Create, rename, move or delete folders (contents move up one level) |
| POST | `/api/ask` | `{"question", "history"?, "folder_id"?}`: answer and sources |
| GET | `/api/search?q=` | Retrieval only |

Write requests must send `X-Jarvis-Request: 1`. This forces a CORS preflight, which the server never approves, so other websites can't change the knowledge base. The API has no authentication: keep it bound to `127.0.0.1`, as the defaults and Compose file do.

MCP clients get two more tools: `search_documents` (passages with locations) and `ask_documents` (grounded answer with sources).

## Configuration

| Variable | Default | |
|---|---|---|
| `ANTHROPIC_API_KEY` | unset | Enables Claude answers (`ant auth login` also works) |
| `JARVIS_LLM_MODEL` | `claude-opus-5-5` | Answer model |
| `JARVIS_DATA_DIR` | `mcp/data` (`/data` in Docker) | Files, SQLite index, model cache |
| `RAG_MAX_UPLOAD_MB` | `50` | Upload limit |
| `RAG_TOP_K` | `6` | Chunks passed to the model |
| `RAG_MIN_SCORE` | `0.5` (fastembed), `0.12` (hash) | Relevance floor |
| `RAG_EMBEDDER` / `RAG_EMBED_MODEL` | `fastembed` / `BAAI/bge-small-en-v1.5` | Set `RAG_EMBEDDER=hash` to skip the model download |
| `RAG_INGEST_WORKERS` | `2` | Documents processed concurrently |

Changing the embedding model re-embeds existing documents on the next start. Scanned PDFs without a text layer fail with a message asking for OCR.
