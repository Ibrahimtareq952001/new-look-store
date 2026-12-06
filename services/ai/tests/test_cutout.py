import io
import os
from collections.abc import Iterator

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.cutout import Segmenter, cutout, get_segmenter
from app.main import app

AUTH = {"Authorization": "Bearer test-token"}


class FakeSegmenter:
    """Returns a fixed mask: opaque in the middle, partly transparent edge, clear outside."""

    def mask(self, img: Image.Image) -> Image.Image:
        m = Image.new("L", img.size, 0)
        w, h = img.size
        d = ImageDraw.Draw(m)
        d.rectangle([w // 4, h // 4, 3 * w // 4, 3 * h // 4], fill=128)
        d.rectangle([w // 3, h // 3, 2 * w // 3, 2 * h // 3], fill=255)
        return m


@pytest.fixture
def client() -> Iterator[TestClient]:
    app.dependency_overrides[get_segmenter] = lambda: FakeSegmenter()
    yield TestClient(app)
    app.dependency_overrides.clear()


def _noise(size: tuple[int, int] = (64, 48)) -> Image.Image:
    rng = np.random.default_rng(1)
    return Image.fromarray(rng.integers(0, 256, (size[1], size[0], 3), dtype=np.uint8), "RGB")


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def test_rgb_is_untouched() -> None:
    src = _noise()
    out = cutout(src, FakeSegmenter())
    assert out.mode == "RGBA" and out.size == src.size
    a = np.asarray(out)
    visible = a[..., 3] > 0
    assert visible.any()
    assert np.array_equal(a[..., :3][visible], np.asarray(src)[visible])


def test_alpha_is_the_mask() -> None:
    src = _noise()
    out = cutout(src, FakeSegmenter())
    assert np.array_equal(np.asarray(out)[..., 3], np.asarray(FakeSegmenter().mask(src)))


def test_endpoint_returns_png_with_untouched_rgb(client: TestClient) -> None:
    src = _noise()
    r = client.post("/cutout", content=_png(src), headers=AUTH)
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    out = np.asarray(Image.open(io.BytesIO(r.content)))
    visible = out[..., 3] > 0
    assert np.array_equal(out[..., :3][visible], np.asarray(src)[visible])


def test_pdf_named_jpg_is_415(client: TestClient) -> None:
    r = client.post(
        "/cutout", content=b"%PDF-1.7\n%fake", headers={**AUTH, "Content-Type": "image/jpeg"}
    )
    assert r.status_code == 415


def test_over_limit_content_length_is_413(client: TestClient) -> None:
    r = client.post("/cutout", content=b"\0" * (16 * 1024 * 1024), headers=AUTH)
    assert r.status_code == 413


async def test_over_limit_is_413_without_reading_it_all(client: TestClient) -> None:
    # Drive the ASGI app directly: TestClient buffers the whole body before the app sees it.
    chunk = b"\0" * (1024 * 1024)
    pulled = 0
    sent: list[dict] = []

    async def receive() -> dict:
        nonlocal pulled
        pulled += 1
        return {"type": "http.request", "body": chunk, "more_body": pulled < 64}

    async def send(message: dict) -> None:
        sent.append(message)

    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
        "scheme": "http", "path": "/cutout", "raw_path": b"/cutout", "query_string": b"",
        "headers": [(b"authorization", b"Bearer test-token")],  # no content-length
        "server": ("test", 80), "client": ("test", 1),
    }
    await app(scope, receive, send)
    assert sent[0]["status"] == 413
    assert pulled == 16  # stopped at the chunk that crossed 15 MB, not at 64


def test_segmenter_protocol_is_satisfied() -> None:
    s: Segmenter = FakeSegmenter()
    assert s.mask(_noise()).mode == "L"


@pytest.mark.model
@pytest.mark.skipif(os.environ.get("AI_MODEL_TESTS") != "1", reason="needs the real model; set AI_MODEL_TESTS=1")
def test_rembg_finds_a_shirt_on_a_busy_background() -> None:
    from app.config import get_settings
    from app.cutout import RembgSegmenter

    rng = np.random.default_rng(7)
    bg = Image.fromarray(rng.integers(0, 256, (512, 512, 3), dtype=np.uint8), "RGB")
    shape = Image.new("L", bg.size, 0)
    d = ImageDraw.Draw(shape)
    d.polygon(
        [(170, 110), (230, 90), (256, 130), (282, 90), (342, 110), (440, 190), (390, 250),
         (350, 220), (350, 440), (162, 440), (162, 220), (122, 250), (72, 190)],
        fill=255,
    )
    bg.paste(Image.new("RGB", bg.size, (200, 20, 30)), mask=shape)
    out = cutout(bg, RembgSegmenter(get_settings().cutout_model))
    got = np.asarray(out)[..., 3] > 127
    want = np.asarray(shape) > 127
    iou = (got & want).sum() / (got | want).sum()
    assert iou >= 0.85
