"""Split segments into overlapping chunks that never cross a page or slide."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .extract import Segment

CHUNK_CHARS = 1000
OVERLAP_CHARS = 180
MIN_TAIL = 200

_BREAKS = ("\n\n", "\n", ". ", "? ", "! ", "; ", ", ", " ")


@dataclass
class Chunk:
    segment_index: int
    unit: str
    number: int
    end_number: int | None
    label: str
    text: str
    start: int  # character offsets inside the segment text
    end: int


def _cut(text: str, start: int, limit: int) -> int:
    """Return an end offset near ``start + limit`` on a natural boundary."""
    hard = start + limit
    if hard >= len(text):
        return len(text)
    window = text[start + limit // 2:hard]
    for sep in _BREAKS:
        pos = window.rfind(sep)
        if pos != -1:
            return start + limit // 2 + pos + len(sep)
    return hard


def chunk_segments(segments: list[Segment]) -> list[Chunk]:
    chunks: list[Chunk] = []
    for index, segment in enumerate(segments):
        text = segment.text
        start = 0
        while start < len(text):
            end = _cut(text, start, CHUNK_CHARS)
            if len(text) - end < MIN_TAIL:
                end = len(text)
            piece = text[start:end].strip()
            if piece:
                lead = len(text[start:end]) - len(text[start:end].lstrip())
                s = start + lead
                e = s + len(piece)
                first, last = segment.number, segment.end_number
                if segment.unit == "lines":
                    first = segment.number + text.count("\n", 0, s)
                    last = segment.number + text.count("\n", 0, e)
                chunks.append(Chunk(index, segment.unit, first, last, segment.label, piece, s, e))
            if end >= len(text):
                break
            next_start = max(end - OVERLAP_CHARS, start + 1)
            # Start the overlap on a word boundary.
            match = re.search(r"\s", text[next_start:end])
            start = next_start + match.end() if match else next_start
    return chunks


def location_label(unit: str, number: int, end_number: int | None = None, label: str = "") -> str:
    if unit == "page":
        return f"Page {number}"
    if unit == "slide":
        return f"Slide {number}"
    if unit == "lines":
        return f"Lines {number}–{end_number}" if end_number and end_number != number else f"Line {number}"
    if unit == "section":
        return f"Section {number}" + (f" · {label}" if label else "")
    return ""
