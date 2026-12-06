"""Rule checks on model answers. Anything that breaks a rule becomes None (unsure)."""
import re
from typing import Any

from pydantic import BaseModel

FORBIDDEN_WORDS_AR = (
    "خصم", "عرض", "عروض", "تخفيض", "تخفيضات", "أوكازيون", "رخيص", "هدية", "هدايا", "سعر", "جنيه",
)  # fmt: skip
FORBIDDEN_WORDS_EN = ("sale", "discount", "offer", "deal", "cheap", "gift", "price", "EGP")
FORBIDDEN_WORDS = FORBIDDEN_WORDS_AR + FORBIDDEN_WORDS_EN

NAME_MAX, DESCRIPTION_MAX, SHORT_MAX = 60, 400, 30

_ARABIC_LETTER = re.compile(r"[ء-يٱ-ۓݐ-ݿﭐ-﷿ﹰ-﻿]")
_LATIN_LETTER = re.compile(r"[A-Za-z]")
_MARKS = re.compile(r"[ـً-ٰٟ]")  # tatweel, diacritics, dagger alef
_ARABIC_WORD = re.compile(r"[ء-ي]+")
_EN_FORBIDDEN = re.compile(
    r"\b(?:" + "|".join(FORBIDDEN_WORDS_EN) + r")s?\b", re.IGNORECASE | re.ASCII
)
_PREFIX = re.compile(r"(?:ال|[وفبل])*")  # attached: ال, و, ف, ب, ل (any mix)


def _normalise(word: str) -> str:
    word = _MARKS.sub("", word)
    return word.translate(str.maketrans("أإآٱ", "اااا")).replace("ى", "ي").replace("ة", "ه")


_AR_FORBIDDEN = {_normalise(w) for w in FORBIDDEN_WORDS_AR}
# "بعرض" is a width ("50 cm wide"), so the ب prefix does not make "offer" out of it.
_NO_BA_PREFIX = {"عرض"}


def _has_forbidden_arabic(text: str) -> bool:
    for token in _ARABIC_WORD.findall(_normalise(text)):
        for i in range(len(token)):
            stem, prefix = token[i:], token[:i]
            if stem not in _AR_FORBIDDEN or not _PREFIX.fullmatch(prefix):
                continue
            if stem in _NO_BA_PREFIX and "ب" in prefix:
                continue
            return True
    return False


def has_forbidden_word(text: str) -> bool:
    return bool(_EN_FORBIDDEN.search(text)) or _has_forbidden_arabic(text)


def _clean(v: Any, *, arabic: bool, max_len: int) -> str | None:
    if not isinstance(v, str):
        return None
    v = v.strip()
    if not v or len(v) > max_len:
        return None
    if arabic:
        if _LATIN_LETTER.search(v) or not _ARABIC_LETTER.search(v):
            return None
    elif _ARABIC_LETTER.search(v) or not _LATIN_LETTER.search(v):
        return None
    return None if has_forbidden_word(v) else v


class Suggestion(BaseModel):
    nameAr: str | None = None
    descriptionAr: str | None = None
    typeKey: str | None = None
    occasions: list[str] = []
    colorNameAr: str | None = None
    materialAr: str | None = None
    nameEn: str | None = None
    descriptionEn: str | None = None
    materialEn: str | None = None
    colorNameEn: str | None = None


class Translation(BaseModel):
    nameEn: str | None = None
    descriptionEn: str | None = None
    materialEn: str | None = None
    colorNamesEn: list[str | None] = []


def clean_suggestion(raw: dict, types: list[str], occasions: list[str]) -> Suggestion:
    def ar(key: str, n: int) -> str | None:
        return _clean(raw.get(key), arabic=True, max_len=n)

    def en(key: str, n: int) -> str | None:
        return _clean(raw.get(key), arabic=False, max_len=n)

    type_key = raw.get("typeKey")
    got = raw.get("occasions")
    kept: list[str] = []
    for o in got if isinstance(got, list) else []:
        if isinstance(o, str) and o in occasions and o not in kept:
            kept.append(o)
    return Suggestion(
        nameAr=ar("nameAr", NAME_MAX),
        descriptionAr=ar("descriptionAr", DESCRIPTION_MAX),
        typeKey=type_key if isinstance(type_key, str) and type_key in types else None,
        occasions=kept,
        colorNameAr=ar("colorNameAr", SHORT_MAX),
        materialAr=ar("materialAr", SHORT_MAX),
        nameEn=en("nameEn", NAME_MAX),
        descriptionEn=en("descriptionEn", DESCRIPTION_MAX),
        materialEn=en("materialEn", SHORT_MAX),
        colorNameEn=en("colorNameEn", SHORT_MAX),
    )


def clean_translation(raw: dict, colour_count: int) -> Translation:
    """colorNamesEn lines up with the Arabic list: same length, None where unsure."""
    got = raw.get("colorNamesEn")
    got = got if isinstance(got, list) else []
    colours = [
        _clean(got[i] if i < len(got) else None, arabic=False, max_len=SHORT_MAX)
        for i in range(colour_count)
    ]
    return Translation(
        nameEn=_clean(raw.get("nameEn"), arabic=False, max_len=NAME_MAX),
        descriptionEn=_clean(raw.get("descriptionEn"), arabic=False, max_len=DESCRIPTION_MAX),
        materialEn=_clean(raw.get("materialEn"), arabic=False, max_len=SHORT_MAX),
        colorNamesEn=colours,
    )
