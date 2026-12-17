"""Text extraction that keeps the real location of every piece of text.

Each extractor returns a list of ``Segment``: one PDF page, one PPTX slide,
one DOCX page (when Word recorded page breaks) or section, or one block of
TXT lines. Locations come only from the file itself; nothing is estimated.
"""

from __future__ import annotations

import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

SUPPORTED = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".txt": "text/plain",
}

MAX_PDF_PAGES = 2000
MAX_ZIP_UNCOMPRESSED = 300 * 1024 * 1024
TXT_LINES_PER_SEGMENT = 80


class ExtractionError(Exception):
    """Raised with a message that is safe to show to the user."""


@dataclass
class Segment:
    unit: str  # page | slide | section | lines
    number: int  # page/slide/section number, or first line for TXT
    label: str  # heading or slide title, may be empty
    text: str
    end_number: int | None = None  # last line for TXT


def _clean(text: str) -> str:
    text = text.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t ]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def check_signature(path: Path, ext: str) -> None:
    """Reject files whose content does not match their extension."""
    with path.open("rb") as handle:
        head = handle.read(8)
    if ext == ".pdf" and not head.startswith(b"%PDF"):
        raise ExtractionError("This file is not a valid PDF.")
    if ext in {".docx", ".pptx"}:
        if not zipfile.is_zipfile(path):
            raise ExtractionError(f"This file is not a valid {ext[1:].upper()} document.")
        with zipfile.ZipFile(path) as archive:
            names = set(archive.namelist())
            total = sum(info.file_size for info in archive.infolist())
        marker = "word/document.xml" if ext == ".docx" else "ppt/presentation.xml"
        if marker not in names:
            raise ExtractionError(f"This file is not a valid {ext[1:].upper()} document.")
        if total > MAX_ZIP_UNCOMPRESSED:
            raise ExtractionError("The document expands to more data than allowed.")


def extract(path: Path, ext: str) -> list[Segment]:
    check_signature(path, ext)
    try:
        if ext == ".pdf":
            segments = _pdf(path)
        elif ext == ".pptx":
            segments = _pptx(path)
        elif ext == ".docx":
            segments = _docx(path)
        elif ext == ".txt":
            segments = _txt(path)
        else:
            raise ExtractionError("Unsupported file type.")
    except ExtractionError:
        raise
    except Exception as exc:  # parser libraries raise many types
        raise ExtractionError(f"Could not read the document ({type(exc).__name__}).") from exc
    segments = [s for s in segments if s.text]
    if not segments:
        raise ExtractionError(
            "No extractable text was found. Scanned PDFs need OCR before upload."
        )
    return segments


def _pdf(path: Path) -> list[Segment]:
    from pypdf import PdfReader

    reader = PdfReader(str(path))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception as exc:
            raise ExtractionError("This PDF is password-protected.") from exc
    if len(reader.pages) > MAX_PDF_PAGES:
        raise ExtractionError(f"PDFs are limited to {MAX_PDF_PAGES} pages.")
    segments = []
    for index, page in enumerate(reader.pages, start=1):
        try:
            text = page.extract_text() or ""
        except Exception:
            text = ""
        segments.append(Segment("page", index, "", _clean(text)))
    return segments


def _pptx(path: Path) -> list[Segment]:
    from pptx import Presentation

    deck = Presentation(str(path))
    segments = []
    for index, slide in enumerate(deck.slides, start=1):
        title = ""
        if slide.shapes.title is not None and slide.shapes.title.has_text_frame:
            title = _clean(slide.shapes.title.text_frame.text)
        parts = []
        for shape in _walk_shapes(slide.shapes):
            if getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                parts.append(shape.text_frame.text)
            if getattr(shape, "has_table", False) and shape.has_table:
                for row in shape.table.rows:
                    parts.append(" | ".join(cell.text for cell in row.cells))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"Speaker notes: {notes}")
        segments.append(Segment("slide", index, title, _clean("\n".join(parts))))
    return segments


def _walk_shapes(shapes):
    for shape in shapes:
        yield shape
        if shape.shape_type == 6:  # MSO_SHAPE_TYPE.GROUP
            yield from _walk_shapes(shape.shapes)


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _docx(path: Path) -> list[Segment]:
    from docx import Document

    body = Document(str(path)).element.body
    # Word writes <w:lastRenderedPageBreak/> where it actually broke pages when
    # it last laid out the file. Those are real page numbers. Without them we
    # fall back to hard page breaks; with neither, we report sections only.
    rendered = any(True for _ in body.iter(f"{W}lastRenderedPageBreak"))
    hard = any(
        el.get(f"{W}type") == "page" for el in body.iter(f"{W}br")
    ) or any(True for _ in body.iter(f"{W}pageBreakBefore"))
    if rendered:
        return _docx_pages(body, mode="rendered")
    if hard:
        return _docx_pages(body, mode="hard")
    return _docx_sections(body)


def _paragraph_heading(p) -> str:
    style = p.find(f"{W}pPr/{W}pStyle")
    if style is None:
        return ""
    name = (style.get(f"{W}val") or "").lower()
    if name.startswith("heading") or name == "title":
        return _clean("".join(t.text or "" for t in p.iter(f"{W}t")))
    return ""


def _docx_blocks(body):
    """Yield top-level paragraphs, flattening tables row by row."""
    for child in body.iterchildren():
        if child.tag == f"{W}p":
            yield child
        elif child.tag == f"{W}tbl":
            for row in child.iter(f"{W}tr"):
                yield row


def _docx_pages(body, mode: str) -> list[Segment]:
    pages: dict[int, list[str]] = {1: []}
    own_heading: dict[int, str] = {}  # first heading that appears on a page
    carried: dict[int, str] = {1: ""}  # heading in effect when a page starts
    state = {"page": 1, "heading": ""}

    def next_page():
        state["page"] += 1
        pages.setdefault(state["page"], [])
        carried[state["page"]] = state["heading"]

    for block in _docx_blocks(body):
        if block.tag == f"{W}tr":
            cells = ["".join(t.text or "" for t in tc.iter(f"{W}t")) for tc in block.iter(f"{W}tc")]
            if mode == "rendered" and next(block.iter(f"{W}lastRenderedPageBreak"), None) is not None:
                next_page()
            pages[state["page"]].append(" | ".join(cells))
            continue
        if mode == "hard" and block.find(f"{W}pPr/{W}pageBreakBefore") is not None and pages[state["page"]]:
            next_page()
        heading = _paragraph_heading(block)
        buffer: list[str] = []
        for el in block.iter():
            tag = el.tag
            is_break = (mode == "rendered" and tag == f"{W}lastRenderedPageBreak") or (
                mode == "hard" and tag == f"{W}br" and el.get(f"{W}type") == "page"
            )
            if is_break:
                pages[state["page"]].append("".join(buffer))
                buffer = []
                next_page()
            elif tag == f"{W}t":
                if heading and el.text and el.text.strip():
                    own_heading.setdefault(state["page"], heading)
                buffer.append(el.text or "")
            elif tag == f"{W}tab":
                buffer.append("\t")
            elif tag == f"{W}br":
                buffer.append("\n")
        pages[state["page"]].append("".join(buffer))
        if heading:
            state["heading"] = heading
    return [
        Segment("page", number, own_heading.get(number) or carried.get(number, ""), _clean("\n".join(lines)))
        for number, lines in sorted(pages.items())
    ]


def _docx_sections(body) -> list[Segment]:
    sections: list[Segment] = []
    lines: list[str] = []
    label = ""

    def flush():
        text = _clean("\n".join(lines))
        if text:
            sections.append(Segment("section", len(sections) + 1, label, text))

    for block in _docx_blocks(body):
        if block.tag == f"{W}tr":
            cells = ["".join(t.text or "" for t in tc.iter(f"{W}t")) for tc in block.iter(f"{W}tc")]
            lines.append(" | ".join(cells))
            continue
        heading = _paragraph_heading(block)
        if heading:
            flush()
            lines = []
            label = heading
        lines.append("".join(
            (el.text or "") if el.tag == f"{W}t" else "\t" if el.tag == f"{W}tab" else ""
            for el in block.iter()
        ))
    flush()
    return sections


def _txt(path: Path) -> list[Segment]:
    raw = path.read_bytes()
    for encoding in ("utf-8-sig", "utf-16"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        text = raw.decode("latin-1")
    if "\x00" in text[:4096]:
        raise ExtractionError("This does not look like a text file.")
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    segments = []
    for start in range(0, len(lines), TXT_LINES_PER_SEGMENT):
        block = lines[start:start + TXT_LINES_PER_SEGMENT]
        # Keep line structure intact so chunk offsets map back to line numbers.
        segments.append(Segment(
            "lines", start + 1, "", "\n".join(line.rstrip() for line in block).strip("\n"),
            end_number=start + len(block),
        ))
        # Leading blank lines were stripped; fix the start line accordingly.
        lead = 0
        for line in block:
            if line.strip():
                break
            lead += 1
        segments[-1].number = start + 1 + lead
    return segments
