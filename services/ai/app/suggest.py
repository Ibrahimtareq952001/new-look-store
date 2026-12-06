"""POST /suggest (photos to an Arabic product suggestion) and POST /translate (Arabic to English)."""
import asyncio
import base64
import binascii
import time
from functools import lru_cache
from typing import Annotated, Any, Literal

import httpx
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator

from app.auth import require_token
from app.config import Settings, get_settings
from app.provider import (
    OpenAICompatProvider,
    ProviderBadOutput,
    ProviderError,
    ProviderTimeout,
    VisionProvider,
)
from app.rules import Translation, clean_suggestion, clean_translation

router = APIRouter(dependencies=[Depends(require_token)])

Occasion = Literal["WORK", "WEDDINGS", "CASUAL", "WINTER"]

SUGGEST_SYSTEM = """You help a small menswear shop in Egypt fill in a product form from photos.
Answer only with JSON that matches the schema.
- Arabic fields (nameAr, descriptionAr, colorNameAr, materialAr) use Arabic script only: no Latin letters.
- English fields (nameEn, descriptionEn, colorNameEn, materialEn) use English only: no Arabic letters.
- nameAr is a short shop-style name, like "قميص كلاسيك قطن".
- descriptionAr is one or two plain sentences about what you can see.
- typeKey is one of the keys you are given, or null.
- occasions holds only the allowed occasions that clearly fit; an empty list if unsure.
- Use null when you are not sure. Never guess.
- Do not write brand names, prices, offers, discounts, sales or gift wording.
- Name a material only if you can clearly see it; otherwise null."""

TRANSLATE_SYSTEM = """You translate menswear product text from Arabic to plain English for a shop website.
Answer only with JSON that matches the schema.
- English letters only: no Arabic letters in any value.
- Keep it short and plain, like a shop label. Do not add facts that are not in the Arabic.
- Use null for a field you cannot translate, or when the Arabic is missing.
- colorNamesEn has one entry per Arabic colour, in the same order.
- Do not write brand names, prices, offers, discounts, sales or gift wording."""

_NULL_STR: dict[str, Any] = {"type": ["string", "null"]}
SUGGEST_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "nameAr", "descriptionAr", "typeKey", "occasions", "colorNameAr", "materialAr",
        "nameEn", "descriptionEn", "materialEn", "colorNameEn",
    ],
    "properties": {
        "nameAr": _NULL_STR,
        "descriptionAr": _NULL_STR,
        "typeKey": _NULL_STR,
        "occasions": {"type": "array", "items": {"type": "string"}},
        "colorNameAr": _NULL_STR,
        "materialAr": _NULL_STR,
        "nameEn": _NULL_STR,
        "descriptionEn": _NULL_STR,
        "materialEn": _NULL_STR,
        "colorNameEn": _NULL_STR,
    },
}  # fmt: skip
TRANSLATE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["nameEn", "descriptionEn", "materialEn", "colorNamesEn"],
    "properties": {
        "nameEn": _NULL_STR,
        "descriptionEn": _NULL_STR,
        "materialEn": _NULL_STR,
        "colorNamesEn": {"type": "array", "items": _NULL_STR},
    },
}


class ProductType(BaseModel):
    key: str
    nameAr: str


class SuggestRequest(BaseModel):
    images: Annotated[list[str], Field(min_length=1, max_length=3)]
    types: list[ProductType]
    occasions: list[Occasion]
    deadline_s: float | None = None  # seconds left in the whole job, from the worker

    @field_validator("images")
    @classmethod
    def _base64(cls, v: list[str]) -> list[str]:
        for item in v:
            try:
                base64.b64decode(item, validate=True)
            except (binascii.Error, ValueError) as e:
                raise ValueError("image is not base64") from e
        return v


class TranslateRequest(BaseModel):
    nameAr: str
    descriptionAr: str | None = None
    materialAr: str | None = None
    colorNamesAr: list[str] = []
    deadline_s: float | None = None


@lru_cache
def get_provider() -> VisionProvider:
    # No client-wide timeout: every call is capped as a whole by `_ask`.
    return OpenAICompatProvider(get_settings(), httpx.AsyncClient(timeout=None))


class _Failed(Exception):
    def __init__(self, status: int, error: str) -> None:
        self.status, self.error = status, error


async def _ask(
    provider: VisionProvider,
    settings: Settings,
    deadline_s: float | None,
    system: str,
    user: str,
    images: list[bytes],
    schema: dict,
) -> dict:
    """One call, plus one retry on bad output only if a whole timeout of budget is still left."""
    started = time.monotonic()
    for attempt in (1, 2):
        left = float("inf") if deadline_s is None else deadline_s - (time.monotonic() - started)
        if left <= 0:
            raise _Failed(504, "timeout")
        try:
            async with asyncio.timeout(min(settings.ai_timeout_s, left)):
                return await provider.complete_json(system, user, images, schema)
        except (TimeoutError, ProviderTimeout) as e:
            raise _Failed(504, "timeout") from e
        except ProviderBadOutput as e:
            left = float("inf") if deadline_s is None else deadline_s - (time.monotonic() - started)
            if attempt == 2 or left < settings.ai_timeout_s:
                raise _Failed(502, "bad_output") from e
        except ProviderError as e:
            raise _Failed(503, "unavailable") from e
    raise AssertionError("unreachable")


def _error(f: _Failed) -> JSONResponse:
    return JSONResponse({"error": f.error}, status_code=f.status)


@router.post("/suggest")
async def suggest(
    req: SuggestRequest,
    provider: Annotated[VisionProvider, Depends(get_provider)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Any:
    types = "\n".join(f"- {t.key}: {t.nameAr}" for t in req.types) or "(none)"
    user = (
        f"Product types (key: Arabic name):\n{types}\n\n"
        f"Allowed occasions: {', '.join(req.occasions) or '(none)'}\n\n"
        "Fill in the product form from the photos."
    )
    images = [base64.b64decode(i) for i in req.images]
    try:
        raw = await _ask(provider, settings, req.deadline_s, SUGGEST_SYSTEM, user, images, SUGGEST_SCHEMA)
    except _Failed as f:
        return _error(f)
    s = clean_suggestion(raw, [t.key for t in req.types], list(req.occasions))
    return {"suggestion": s.model_dump()}


@router.post("/translate")
async def translate(
    req: TranslateRequest,
    provider: Annotated[VisionProvider, Depends(get_provider)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> Any:
    colours = "\n".join(f"{i + 1}. {c}" for i, c in enumerate(req.colorNamesAr)) or "(none)"
    user = (
        f"nameAr: {req.nameAr}\n"
        f"descriptionAr: {req.descriptionAr or 'null'}\n"
        f"materialAr: {req.materialAr or 'null'}\n"
        f"colorNamesAr:\n{colours}"
    )
    try:
        raw = await _ask(provider, settings, req.deadline_s, TRANSLATE_SYSTEM, user, [], TRANSLATE_SCHEMA)
    except _Failed as f:
        return _error(f)
    t: Translation = clean_translation(
        raw,
        descriptionAr=req.descriptionAr,
        materialAr=req.materialAr,
        colorNamesAr=req.colorNamesAr,
    )
    return t.model_dump()
