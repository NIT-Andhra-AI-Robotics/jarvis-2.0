"""HTTP routes for the knowledge base, mounted on the Jarvis FastMCP server."""

from __future__ import annotations

import asyncio
import mimetypes
import os
from pathlib import Path

from starlette.requests import Request
from starlette.responses import FileResponse, JSONResponse, Response

from .answer import MODEL, ask, llm_configured, retrieve
from .chunking import location_label
from .extract import SUPPORTED
from .pipeline import KnowledgeBase

WEB_DIR = Path(__file__).resolve().parent.parent / "web"
DATA_DIR = Path(os.getenv("JARVIS_DATA_DIR", Path(__file__).resolve().parent.parent / "data"))
CSRF_HEADER = "x-jarvis-request"

_kb: KnowledgeBase | None = None
_start_lock = asyncio.Lock()


async def knowledge_base() -> KnowledgeBase:
    """Create the knowledge base on first use, inside the server's event loop."""
    global _kb
    if _kb is None:
        async with _start_lock:
            if _kb is None:
                kb = KnowledgeBase(DATA_DIR)
                await kb.startup()
                _kb = kb
    return _kb


ERROR_CODES = {400: "invalid_request", 403: "forbidden", 404: "not_found", 409: "conflict", 413: "file_too_large"}


def _error(message: str, status: int = 400) -> JSONResponse:
    # Same shape as the frontend's API contract: {"error": {"code", "message"}}.
    return JSONResponse(
        {"error": {"code": ERROR_CODES.get(status, "error"), "message": message}}, status_code=status
    )


def _guard(request: Request) -> JSONResponse | None:
    # Requiring a custom header forces a CORS preflight, which this server never
    # approves, so other websites can't send write requests to the local API.
    if request.headers.get(CSRF_HEADER) != "1":
        return _error("Missing request header.", 403)
    return None


async def _json(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        return {}
    return body if isinstance(body, dict) else {}


def _clean_name(value, limit: int = 200) -> str:
    name = " ".join(str(value or "").split())
    return "".join(ch for ch in name if ch not in '\\/:*?"<>|')[:limit].strip()


def register(mcp) -> None:
    route = mcp.custom_route

    # ---- UI ------------------------------------------------------------
    @route("/", methods=["GET"], include_in_schema=False)
    async def index(request: Request) -> Response:
        return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-cache"})

    @route("/ui/{path:path}", methods=["GET"], include_in_schema=False)
    async def static(request: Request) -> Response:
        target = (WEB_DIR / request.path_params["path"]).resolve()
        if not target.is_file() or WEB_DIR not in target.parents:
            return Response(status_code=404)
        return FileResponse(target, headers={"Cache-Control": "no-cache"})

    # ---- overview ------------------------------------------------------
    @route("/api/kb", methods=["GET"])
    async def overview(request: Request) -> Response:
        kb = await knowledge_base()
        embedder = kb.embedder()
        return JSONResponse({
            "folders": kb.store.folders(),
            "documents": kb.store.documents(),
            "stats": kb.store.stats(),
            "config": {
                "model": MODEL,
                "llm_configured": llm_configured(),
                "embedder": embedder.name,
                "max_upload_mb": kb.max_bytes // (1024 * 1024),
                "extensions": sorted(SUPPORTED),
            },
        })

    # ---- documents -----------------------------------------------------
    @route("/api/documents", methods=["POST"])
    async def upload(request: Request) -> Response:
        if denied := _guard(request):
            return denied
        kb = await knowledge_base()
        length = int(request.headers.get("content-length") or 0)
        if length > kb.max_bytes + 64 * 1024:
            return _error(f"File is larger than {kb.max_bytes // (1024 * 1024)} MB.", 413)
        try:
            async with request.form(max_files=1, max_fields=4) as form:
                upload_file = form.get("file")
                if upload_file is None or isinstance(upload_file, str):
                    return _error("No file was sent.")
                folder_id = form.get("folder_id") or None
                doc = await kb.add_upload(upload_file.filename, upload_file, folder_id)
        except ValueError as exc:
            return _error(str(exc))
        doc.pop("sha256", None)
        return JSONResponse(doc, status_code=201)

    @route("/api/documents/{doc_id}", methods=["GET", "PATCH", "DELETE"])
    async def document(request: Request) -> Response:
        kb = await knowledge_base()
        doc_id = request.path_params["doc_id"]
        doc = kb.store.document(doc_id)
        if not doc:
            return _error("Document not found.", 404)
        if request.method == "GET":
            doc.pop("sha256", None)
            return JSONResponse(doc)
        if denied := _guard(request):
            return denied
        if request.method == "DELETE":
            kb.delete(doc_id)
            return JSONResponse({"deleted": doc_id})
        body = await _json(request)
        changes = {}
        if "name" in body:
            name = _clean_name(body["name"])
            if not name:
                return _error("Name cannot be empty.")
            if Path(name).suffix.lower() != doc["ext"]:
                name += doc["ext"]
            changes["name"] = name
        if "folder_id" in body:
            folder_id = body["folder_id"] or None
            if folder_id and not kb.store.folder(folder_id):
                return _error("Folder not found.", 404)
            changes["folder_id"] = folder_id
        kb.store.update_document(doc_id, **changes)
        updated = kb.store.document(doc_id)
        updated.pop("sha256", None)
        return JSONResponse(updated)

    @route("/api/documents/{doc_id}/cancel", methods=["POST"])
    async def cancel(request: Request) -> Response:
        if denied := _guard(request):
            return denied
        kb = await knowledge_base()
        if not kb.cancel(request.path_params["doc_id"]):
            return _error("This document is not being processed.", 409)
        return JSONResponse({"cancelled": request.path_params["doc_id"]})

    @route("/api/documents/{doc_id}/file", methods=["GET"])
    async def original(request: Request) -> Response:
        kb = await knowledge_base()
        doc = kb.store.document(request.path_params["doc_id"])
        if not doc or not kb.file_path(doc).is_file():
            return _error("Document not found.", 404)
        inline = doc["ext"] in {".pdf", ".txt"} and request.query_params.get("download") != "1"
        media = "text/plain; charset=utf-8" if doc["ext"] == ".txt" else SUPPORTED[doc["ext"]]
        headers = {"X-Content-Type-Options": "nosniff"}
        if doc["ext"] == ".txt":
            headers["Content-Security-Policy"] = "sandbox"
        return FileResponse(
            kb.file_path(doc), media_type=media, filename=doc["name"], headers=headers,
            content_disposition_type="inline" if inline else "attachment",
        )

    @route("/api/documents/{doc_id}/content", methods=["GET"])
    async def content(request: Request) -> Response:
        kb = await knowledge_base()
        doc = kb.store.document(request.path_params["doc_id"])
        if not doc:
            return _error("Document not found.", 404)
        segments = kb.store.segments(doc["id"])
        for s in segments:
            s["location"] = location_label(s["unit"], s["number"], s["end_number"], s["label"])
        doc.pop("sha256", None)
        return JSONResponse({"document": doc, "segments": segments})

    # ---- folders -------------------------------------------------------
    @route("/api/folders", methods=["POST"])
    async def create_folder(request: Request) -> Response:
        if denied := _guard(request):
            return denied
        kb = await knowledge_base()
        body = await _json(request)
        name = _clean_name(body.get("name"), 120)
        parent_id = body.get("parent_id") or None
        if not name:
            return _error("Folder name cannot be empty.")
        if parent_id and not kb.store.folder(parent_id):
            return _error("Parent folder not found.", 404)
        return JSONResponse(kb.store.create_folder(name, parent_id), status_code=201)

    @route("/api/folders/{folder_id}", methods=["PATCH", "DELETE"])
    async def folder(request: Request) -> Response:
        if denied := _guard(request):
            return denied
        kb = await knowledge_base()
        folder_id = request.path_params["folder_id"]
        if not kb.store.folder(folder_id):
            return _error("Folder not found.", 404)
        if request.method == "DELETE":
            kb.store.delete_folder(folder_id)
            return JSONResponse({"deleted": folder_id})
        body = await _json(request)
        changes = {}
        if "name" in body:
            name = _clean_name(body["name"], 120)
            if not name:
                return _error("Folder name cannot be empty.")
            changes["name"] = name
        if "parent_id" in body:
            parent_id = body["parent_id"] or None
            if parent_id and (not kb.store.folder(parent_id) or parent_id in kb.store.descendants(folder_id)):
                return _error("A folder can't be moved into itself.")
            changes["parent_id"] = parent_id
        kb.store.update_folder(folder_id, **changes)
        return JSONResponse(kb.store.folder(folder_id))

    # ---- question answering --------------------------------------------
    @route("/api/ask", methods=["POST"])
    async def ask_route(request: Request) -> Response:
        if denied := _guard(request):
            return denied
        kb = await knowledge_base()
        body = await _json(request)
        question = " ".join(str(body.get("question") or "").split())[:2000]
        if not question:
            return _error("Ask a question.")
        history = body.get("history") if isinstance(body.get("history"), list) else []
        history = [h for h in history if isinstance(h, dict)]
        folder_id = body.get("folder_id") or None
        return JSONResponse(await ask(kb, question, history, folder_id))

    @route("/api/search", methods=["GET"])
    async def search(request: Request) -> Response:
        kb = await knowledge_base()
        query = request.query_params.get("q", "").strip()[:500]
        if not query:
            return JSONResponse({"results": []})
        hits = await asyncio.to_thread(retrieve, kb, query, 8)
        return JSONResponse({"results": [
            {k: h[k] for k in ("doc_id", "doc_name", "ext", "location", "segment_idx", "char_start",
                                "char_end", "text", "score")}
            for h in hits
        ]})


mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")
