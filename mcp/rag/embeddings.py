"""Local text embeddings.

The default is fastembed's ONNX build of BAAI/bge-small-en-v1.5, which runs on
CPU without an API key. The model downloads once into the data directory. If
fastembed or the model is unavailable, a deterministic hashed bag-of-words
embedder keeps the knowledge base usable with keyword-level retrieval.
"""

from __future__ import annotations

import hashlib
import logging
import os
import re
import threading

import numpy as np

logger = logging.getLogger("fastmcp.rag.embeddings")

DEFAULT_MODEL = "BAAI/bge-small-en-v1.5"


class HashEmbedder:
    name = "hash-1024"
    dim = 1024
    min_score = 0.12

    def _vector(self, text: str) -> np.ndarray:
        vector = np.zeros(self.dim, dtype=np.float32)
        tokens = re.findall(r"[a-z0-9]+", text.lower())
        grams = tokens + [f"{a}_{b}" for a, b in zip(tokens, tokens[1:])]
        for token in grams:
            digest = hashlib.blake2b(token.encode(), digest_size=8).digest()
            index = int.from_bytes(digest[:4], "little") % self.dim
            sign = 1.0 if digest[4] & 1 else -1.0
            vector[index] += sign
        vector = np.sign(vector) * np.log1p(np.abs(vector))
        norm = np.linalg.norm(vector)
        return vector / norm if norm else vector

    def passages(self, texts: list[str]) -> np.ndarray:
        return np.stack([self._vector(t) for t in texts]) if texts else np.zeros((0, self.dim), np.float32)

    def query(self, text: str) -> np.ndarray:
        return self._vector(text)


class FastEmbedder:
    min_score = 0.5

    def __init__(self, model_name: str, cache_dir: str):
        from fastembed import TextEmbedding

        self.model = TextEmbedding(model_name=model_name, cache_dir=cache_dir)
        self.name = f"fastembed:{model_name}"
        self.dim = len(next(iter(self.model.query_embed(["probe"]))))

    @staticmethod
    def _normalise(matrix: np.ndarray) -> np.ndarray:
        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        norms[norms == 0] = 1
        return (matrix / norms).astype(np.float32)

    def passages(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, self.dim), np.float32)
        return self._normalise(np.array(list(self.model.passage_embed(texts)), dtype=np.float32))

    def query(self, text: str) -> np.ndarray:
        return self._normalise(np.array(list(self.model.query_embed([text])), dtype=np.float32))[0]


_embedder = None
_lock = threading.Lock()


def get_embedder(cache_dir: str):
    """Load the embedder once. Safe to call from worker threads."""
    global _embedder
    with _lock:
        if _embedder is None:
            choice = os.getenv("RAG_EMBEDDER", "fastembed").lower()
            if choice != "hash":
                try:
                    _embedder = FastEmbedder(os.getenv("RAG_EMBED_MODEL", DEFAULT_MODEL), cache_dir)
                except Exception as exc:
                    logger.warning("rag embedder_fallback reason=%s", type(exc).__name__)
            if _embedder is None:
                _embedder = HashEmbedder()
            override = os.getenv("RAG_MIN_SCORE")
            if override:
                _embedder.min_score = float(override)
            logger.info("rag embedder=%s", _embedder.name)
        return _embedder
