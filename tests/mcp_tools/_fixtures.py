import io
from collections.abc import Sequence

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject


def make_pdf_bytes(pages: Sequence[str], *, title: str | None = None) -> bytes:
    """Create a valid PDF byte payload containing the given page text lines."""
    writer = PdfWriter()
    if title is not None:
        writer.add_metadata({"/Title": title})

    for line in pages:
        page = writer.add_blank_page(width=300, height=200)
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        stream = DecodedStreamObject()
        literal = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        stream.set_data(f"BT /F1 12 Tf 20 150 Td ({literal}) Tj ET".encode("ascii"))
        page[NameObject("/Contents")] = stream

    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()
