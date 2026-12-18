"""SQLite metadata store with an in-memory cosine-similarity vector index.

Folders, documents, extracted segments and chunks (with their embeddings) live
in one SQLite file. The embedding matrix is loaded into numpy on first search
and rebuilt only when chunks change, which keeps search fast for personal and
team-sized knowledge bases without running a separate vector database.
"""

from __future__ import annotations

import sqlite3
import threading
import time
import uuid
from pathlib import Path

import numpy as np

SCHEMA = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ext TEXT NOT NULL,
    size INTEGER NOT NULL,
    folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
    status TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT '',
    progress REAL NOT NULL DEFAULT 0,
    error TEXT,
    unit TEXT,
    segment_count INTEGER NOT NULL DEFAULT 0,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS segments (
    doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    idx INTEGER NOT NULL,
    unit TEXT NOT NULL,
    number INTEGER NOT NULL,
    end_number INTEGER,
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    PRIMARY KEY (doc_id, idx)
);
CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    segment_idx INTEGER NOT NULL,
    unit TEXT NOT NULL,
    number INTEGER NOT NULL,
    end_number INTEGER,
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    char_start INTEGER NOT NULL,
    char_end INTEGER NOT NULL,
    model TEXT NOT NULL,
    embedding BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS chunks_doc ON chunks(doc_id);
"""

DOC_FIELDS = (
    "id, name, ext, size, folder_id, status, stage, progress, error, unit, "
    "segment_count, chunk_count, created_at, updated_at"
)


def new_id() -> str:
    return uuid.uuid4().hex[:16]


class Store:
    def __init__(self, db_path: Path):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(db_path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.RLock()
        with self.lock:
            self.db.executescript(SCHEMA)
        self._index: tuple[str, np.ndarray, list[sqlite3.Row]] | None = None

    # ---- helpers -------------------------------------------------------
    def _all(self, sql: str, args=()) -> list[dict]:
        with self.lock:
            return [dict(r) for r in self.db.execute(sql, args).fetchall()]

    def _one(self, sql: str, args=()) -> dict | None:
        with self.lock:
            row = self.db.execute(sql, args).fetchone()
        return dict(row) if row else None

    def _exec(self, sql: str, args=()) -> int:
        with self.lock:
            return self.db.execute(sql, args).rowcount

    # ---- folders -------------------------------------------------------
    def folders(self) -> list[dict]:
        return self._all("SELECT id, name, parent_id, created_at FROM folders ORDER BY name COLLATE NOCASE")

    def folder(self, folder_id: str) -> dict | None:
        return self._one("SELECT id, name, parent_id, created_at FROM folders WHERE id = ?", (folder_id,))

    def create_folder(self, name: str, parent_id: str | None) -> dict:
        folder_id = new_id()
        self._exec(
            "INSERT INTO folders (id, name, parent_id, created_at) VALUES (?, ?, ?, ?)",
            (folder_id, name, parent_id, time.time()),
        )
        return self.folder(folder_id)

    def update_folder(self, folder_id: str, **fields) -> None:
        for key, value in fields.items():
            if key in {"name", "parent_id"}:
                self._exec(f"UPDATE folders SET {key} = ? WHERE id = ?", (value, folder_id))

    def ancestors(self, folder_id: str | None) -> list[str]:
        chain, seen = [], set()
        while folder_id and folder_id not in seen:
            seen.add(folder_id)
            chain.append(folder_id)
            row = self.folder(folder_id)
            folder_id = row["parent_id"] if row else None
        return chain

    def descendants(self, folder_id: str) -> set[str]:
        children: dict[str | None, list[str]] = {}
        for f in self.folders():
            children.setdefault(f["parent_id"], []).append(f["id"])
        found, stack = {folder_id}, [folder_id]
        while stack:
            for child in children.get(stack.pop(), []):
                if child not in found:
                    found.add(child)
                    stack.append(child)
        return found

    def delete_folder(self, folder_id: str) -> None:
        """Delete a folder; its documents and subfolders move up one level."""
        folder = self.folder(folder_id)
        if not folder:
            return
        with self.lock:
            self.db.execute("BEGIN")
            try:
                self.db.execute("UPDATE folders SET parent_id = ? WHERE parent_id = ?", (folder["parent_id"], folder_id))
                self.db.execute("UPDATE documents SET folder_id = ? WHERE folder_id = ?", (folder["parent_id"], folder_id))
                self.db.execute("DELETE FROM folders WHERE id = ?", (folder_id,))
                self.db.execute("COMMIT")
            except Exception:
                self.db.execute("ROLLBACK")
                raise

    # ---- documents -----------------------------------------------------
    def documents(self) -> list[dict]:
        return self._all(f"SELECT {DOC_FIELDS} FROM documents ORDER BY created_at DESC")

    def document(self, doc_id: str) -> dict | None:
        return self._one(f"SELECT {DOC_FIELDS}, sha256 FROM documents WHERE id = ?", (doc_id,))

    def create_document(self, doc_id: str, name: str, ext: str, size: int, folder_id: str | None, sha256: str) -> dict:
        now = time.time()
        self._exec(
            "INSERT INTO documents (id, name, ext, size, folder_id, status, stage, sha256, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, 'processing', 'queued', ?, ?, ?)",
            (doc_id, name, ext, size, folder_id, sha256, now, now),
        )
        return self.document(doc_id)

    def update_document(self, doc_id: str, **fields) -> None:
        allowed = {"name", "folder_id", "status", "stage", "progress", "error", "unit", "segment_count", "chunk_count"}
        sets = [f"{k} = ?" for k in fields if k in allowed]
        if not sets:
            return
        values = [v for k, v in fields.items() if k in allowed]
        self._exec(
            f"UPDATE documents SET {', '.join(sets)}, updated_at = ? WHERE id = ?",
            (*values, time.time(), doc_id),
        )

    def delete_document(self, doc_id: str) -> None:
        with self.lock:
            self.db.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
            self._index = None

    def segments(self, doc_id: str) -> list[dict]:
        return self._all(
            "SELECT idx, unit, number, end_number, label, text FROM segments WHERE doc_id = ? ORDER BY idx",
            (doc_id,),
        )

    def save_index(self, doc_id: str, unit: str, segments, chunks, vectors: np.ndarray, model: str) -> None:
        """Atomically store a document's segments and embedded chunks."""
        with self.lock:
            self.db.execute("BEGIN")
            try:
                self.db.execute("DELETE FROM segments WHERE doc_id = ?", (doc_id,))
                self.db.execute("DELETE FROM chunks WHERE doc_id = ?", (doc_id,))
                self.db.executemany(
                    "INSERT INTO segments VALUES (?, ?, ?, ?, ?, ?, ?)",
                    [(doc_id, i, s.unit, s.number, s.end_number, s.label, s.text) for i, s in enumerate(segments)],
                )
                self.db.executemany(
                    "INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    [
                        (new_id(), doc_id, seq, c.segment_index, c.unit, c.number, c.end_number, c.label,
                         c.text, c.start, c.end, model, vectors[seq].astype(np.float32).tobytes())
                        for seq, c in enumerate(chunks)
                    ],
                )
                self.db.execute(
                    "UPDATE documents SET status = 'completed', stage = 'indexed', progress = 1, error = NULL, "
                    "unit = ?, segment_count = ?, chunk_count = ?, updated_at = ? WHERE id = ?",
                    (unit, len(segments), len(chunks), time.time(), doc_id),
                )
                self.db.execute("COMMIT")
            except Exception:
                self.db.execute("ROLLBACK")
                raise
            self._index = None

    def stats(self) -> dict:
        row = self._one(
            "SELECT COUNT(*) AS documents, COALESCE(SUM(chunk_count), 0) AS chunks, "
            "COALESCE(SUM(status = 'completed'), 0) AS indexed FROM documents"
        )
        return {"total_documents": row["documents"], "indexed_documents": row["indexed"], "total_chunks": row["chunks"]}

    def stale_models(self, model: str) -> list[str]:
        return [r["doc_id"] for r in self._all("SELECT DISTINCT doc_id FROM chunks WHERE model != ?", (model,))]

    def mark_interrupted(self) -> list[str]:
        """Documents left 'processing' by a previous run."""
        return [r["id"] for r in self._all("SELECT id FROM documents WHERE status = 'processing'")]

    # ---- search --------------------------------------------------------
    def _load_index(self, model: str):
        with self.lock:
            if self._index is None or self._index[0] != model:
                rows = self.db.execute(
                    "SELECT c.id, c.doc_id, c.seq, c.segment_idx, c.unit, c.number, c.end_number, c.label, "
                    "c.text, c.char_start, c.char_end, c.embedding FROM chunks c "
                    "JOIN documents d ON d.id = c.doc_id WHERE d.status = 'completed' AND c.model = ?",
                    (model,),
                ).fetchall()
                if rows:
                    matrix = np.stack([np.frombuffer(r["embedding"], dtype=np.float32) for r in rows])
                else:
                    matrix = np.zeros((0, 1), np.float32)
                self._index = (model, matrix, rows)
            return self._index

    def search(self, query_vector: np.ndarray, model: str, k: int, doc_ids: set[str] | None = None) -> list[dict]:
        _, matrix, rows = self._load_index(model)
        if not rows:
            return []
        scores = matrix @ query_vector.astype(np.float32)
        if doc_ids is not None:
            mask = np.array([r["doc_id"] in doc_ids for r in rows])
            scores = np.where(mask, scores, -np.inf)
        order = np.argsort(-scores)[: k * 3]
        results = []
        for i in order:
            if not np.isfinite(scores[i]):
                break
            row = {key: rows[i][key] for key in rows[i].keys() if key != "embedding"}
            row["score"] = float(scores[i])
            results.append(row)
        return results[: k * 3]
