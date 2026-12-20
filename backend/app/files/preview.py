"""First-page previews of PDF files, rendered once and kept next to the file in storage."""

import asyncio
import io
import threading
from collections.abc import AsyncIterator

import pypdfium2 as pdfium

from app.core.storage import get_storage

WIDTH = 480  # pixels: sharp enough for a 240 px card on high-density screens
MAX_PDF_BYTES = 30 * 1024 * 1024  # larger files get no preview (the icon is shown)
_lock = threading.Lock()  # pdfium is not thread-safe


def can_preview(name: str) -> bool:
    return name.lower().endswith(".pdf")


def preview_key(storage_key: str) -> str:
    return f"{storage_key}.p1.jpg"


def render_first_page(pdf: bytes) -> bytes | None:
    """JPEG of page 1, or None when the PDF can't be read (broken, encrypted, empty)."""
    with _lock:
        try:
            doc = pdfium.PdfDocument(pdf)
        except pdfium.PdfiumError:
            return None
        try:
            if len(doc) == 0:
                return None
            page = doc[0]
            width, height = page.get_size()
            if width <= 0 or height <= 0:
                return None
            scale = WIDTH / width
            # Very tall pages (receipts, long exports): only the top part, like an A4 page.
            crop_bottom = max(0.0, height - width * 1.42)
            image = page.render(scale=scale, crop=(0, crop_bottom, 0, 0)).to_pil()
        except pdfium.PdfiumError:
            return None
        finally:
            doc.close()
    out = io.BytesIO()
    image.convert("RGB").save(out, "JPEG", quality=80, optimize=True)
    return out.getvalue()


async def _read(key: str, limit: int) -> bytes | None:
    data = bytearray()
    async for chunk in get_storage().open(key):
        data += chunk
        if len(data) > limit:
            return None
    return bytes(data)


async def _once(data: bytes) -> AsyncIterator[bytes]:
    yield data


async def first_page(storage_key: str) -> bytes | None:
    """The stored preview, made on first use. None when the file has no preview."""
    storage, key = get_storage(), preview_key(storage_key)
    try:
        return await _read(key, MAX_PDF_BYTES)
    except Exception:  # not made yet (file missing or 404 from Nextcloud)
        pass
    pdf = await _read(storage_key, MAX_PDF_BYTES)
    if pdf is None:
        return None
    jpeg = await asyncio.to_thread(render_first_page, pdf)
    if jpeg is not None:
        await storage.save(key, _once(jpeg))
    return jpeg
