"""POST /cutout: image bytes in, RGBA PNG of the garment out. Only alpha is new."""
import io
import threading
from functools import lru_cache
from typing import Any, Protocol

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps, UnidentifiedImageError

from app.auth import require_token
from app.config import get_settings


class Segmenter(Protocol):
    def mask(self, img: Image.Image) -> Image.Image:
        """Mode L, same size as img."""
        ...


class RembgSegmenter:
    """One rembg session, made on first use and shared."""

    def __init__(self, model_name: str) -> None:
        self.model_name = model_name
        self._session: Any = None
        self._lock = threading.Lock()

    def _get_session(self) -> Any:
        with self._lock:
            if self._session is None:
                import rembg

                self._session = rembg.new_session(self.model_name)
            return self._session

    def mask(self, img: Image.Image) -> Image.Image:
        import rembg

        out = rembg.remove(img, session=self._get_session(), only_mask=True)
        return out.convert("L")


def cutout(img: Image.Image, segmenter: Segmenter) -> Image.Image:
    """RGB channels are the input's own pixels; only alpha comes from the mask."""
    rgb = img.convert("RGB")
    alpha = segmenter.mask(rgb)
    if alpha.mode != "L" or alpha.size != rgb.size:
        raise ValueError("segmenter must return an L mask of the image's size")
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    return out


@lru_cache
def get_segmenter() -> Segmenter:
    return RembgSegmenter(get_settings().cutout_model)


async def _read_limited(request: Request, limit: int) -> bytes:
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise HTTPException(status_code=413, detail="image too large")
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > limit:
            raise HTTPException(status_code=413, detail="image too large")
    return bytes(buf)


def _decode(data: bytes) -> Image.Image:
    try:
        img = Image.open(io.BytesIO(data))
        if img.format not in {"JPEG", "PNG", "MPO", "WEBP"}:
            raise UnidentifiedImageError(img.format)
        img.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, SyntaxError) as exc:
        raise HTTPException(status_code=415, detail="not a JPEG, PNG or WebP image") from exc
    return ImageOps.exif_transpose(img)


def _run(data: bytes, segmenter: Segmenter) -> bytes:
    out = cutout(_decode(data), segmenter)
    buf = io.BytesIO()
    out.save(buf, "PNG")
    return buf.getvalue()


router = APIRouter()


@router.post("/cutout", dependencies=[Depends(require_token)])
async def cutout_endpoint(
    request: Request, segmenter: Segmenter = Depends(get_segmenter)
) -> Response:
    data = await _read_limited(request, get_settings().max_upload_mb * 1024 * 1024)
    png = await run_in_threadpool(_run, data, segmenter)
    return Response(content=png, media_type="image/png")
