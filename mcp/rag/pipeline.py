"""Ingestion pipeline: extract -> chunk -> embed -> index, run in the background."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
from pathlib import Path

import numpy as np

from .chunking import chunk_segments
from .embeddings import get_embedder
from .extract import SUPPORTED, ExtractionError, extract
from .store import Store, new_id

logger = logging.getLogger("fastmcp.rag.pipeline")

EMBED_BATCH = 32


class Cancelled(Exception):
    pass


class KnowledgeBase:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.files_dir = data_dir / "files"
        self.files_dir.mkdir(parents=True, exist_ok=True)
        self.model_dir = data_dir / "models"
        self.store = Store(data_dir / "knowledge.sqlite3")
        self.max_bytes = int(os.getenv("RAG_MAX_UPLOAD_MB", "50")) * 1024 * 1024
        self._slots = asyncio.Semaphore(int(os.getenv("RAG_INGEST_WORKERS", "2")))
        self._cancelled: set[str] = set()
        self._tasks: dict[str, asyncio.Task] = {}

    # ---- lifecycle -----------------------------------------------------
    def embedder(self):
        return get_embedder(str(self.model_dir))

    async def startup(self) -> None:
        """Resume interrupted work and re-embed chunks from another model."""
        pending = self.store.mark_interrupted()
        embedder = await asyncio.to_thread(self.embedder)
        for doc_id in self.store.stale_models(embedder.name):
            if doc_id not in pending:
                self.store.update_document(doc_id, status="processing", stage="queued", progress=0)
                pending.append(doc_id)
        for doc_id in pending:
            self.schedule(doc_id)

    def file_path(self, doc: dict) -> Path:
        return self.files_dir / f"{doc['id']}{doc['ext']}"

    # ---- upload --------------------------------------------------------
    async def add_upload(self, filename: str, source, folder_id: str | None) -> dict:
        """Persist an uploaded file and queue it. ``source`` is a file-like object."""
        name = Path(filename or "").name.strip()[:200]
        ext = Path(name).suffix.lower()
        if not name or ext not in SUPPORTED:
            raise ValueError("Unsupported file type. Upload PDF, DOCX, PPTX or TXT files.")
        if folder_id and not self.store.folder(folder_id):
            raise ValueError("The target folder no longer exists.")
        doc_id = new_id()
        target = self.files_dir / f"{doc_id}{ext}"
        digest = hashlib.sha256()
        size = 0
        try:
            with target.open("wb") as out:
                while block := await source.read(1024 * 1024):
                    size += len(block)
                    if size > self.max_bytes:
                        raise ValueError(f"File is larger than {self.max_bytes // (1024 * 1024)} MB.")
                    digest.update(block)
                    out.write(block)
        except BaseException:
            target.unlink(missing_ok=True)
            raise
        if size == 0:
            target.unlink(missing_ok=True)
            raise ValueError("The file is empty.")
        doc = self.store.create_document(doc_id, name, ext, size, folder_id, digest.hexdigest())
        self.schedule(doc_id)
        return doc

    def schedule(self, doc_id: str) -> None:
        task = asyncio.create_task(self._ingest(doc_id))
        self._tasks[doc_id] = task
        task.add_done_callback(lambda _: self._tasks.pop(doc_id, None))

    def cancel(self, doc_id: str) -> bool:
        doc = self.store.document(doc_id)
        if not doc or doc["status"] != "processing":
            return False
        self._cancelled.add(doc_id)
        return True

    def delete(self, doc_id: str) -> bool:
        doc = self.store.document(doc_id)
        if not doc:
            return False
        if doc["status"] == "processing":
            self._cancelled.add(doc_id)
        self.store.delete_document(doc_id)
        self.file_path(doc).unlink(missing_ok=True)
        return True

    # ---- processing ----------------------------------------------------
    def _check(self, doc_id: str) -> None:
        if doc_id in self._cancelled:
            raise Cancelled()

    def _process(self, doc_id: str) -> None:
        """Blocking work, run in a worker thread."""
        doc = self.store.document(doc_id)
        if not doc:
            raise Cancelled()
        self.store.update_document(doc_id, stage="extracting", progress=0.05)
        segments = extract(self.file_path(doc), doc["ext"])
        self._check(doc_id)

        self.store.update_document(doc_id, stage="chunking", progress=0.15)
        chunks = chunk_segments(segments)
        self._check(doc_id)

        self.store.update_document(doc_id, stage="embedding", progress=0.2)
        embedder = self.embedder()
        vectors = []
        for start in range(0, len(chunks), EMBED_BATCH):
            batch = chunks[start:start + EMBED_BATCH]
            # Prefix the location so retrieval can match "slide 8" style questions.
            vectors.append(embedder.passages([f"{c.label}\n{c.text}" if c.label else c.text for c in batch]))
            self._check(doc_id)
            done = min(start + EMBED_BATCH, len(chunks)) / len(chunks)
            self.store.update_document(doc_id, progress=0.2 + 0.75 * done)

        matrix = np.concatenate(vectors) if vectors else np.zeros((0, embedder.dim), np.float32)
        self.store.update_document(doc_id, stage="indexing", progress=0.97)
        self._check(doc_id)
        self.store.save_index(doc_id, segments[0].unit, segments, chunks, matrix, embedder.name)

    async def _ingest(self, doc_id: str) -> None:
        async with self._slots:
            try:
                self._check(doc_id)
                await asyncio.to_thread(self._process, doc_id)
                logger.info("rag indexed doc=%s", doc_id)
            except Cancelled:
                self._remove_cancelled(doc_id)
            except ExtractionError as exc:
                self.store.update_document(doc_id, status="failed", stage="failed", error=str(exc))
            except Exception as exc:
                logger.exception("rag ingest_failed doc=%s", doc_id)
                self.store.update_document(
                    doc_id, status="failed", stage="failed",
                    error=f"Processing failed ({type(exc).__name__}).",
                )
            finally:
                if doc_id in self._cancelled and self.store.document(doc_id):
                    self._remove_cancelled(doc_id)
                self._cancelled.discard(doc_id)

    def _remove_cancelled(self, doc_id: str) -> None:
        doc = self.store.document(doc_id)
        if doc:
            self.store.delete_document(doc_id)
            self.file_path(doc).unlink(missing_ok=True)
