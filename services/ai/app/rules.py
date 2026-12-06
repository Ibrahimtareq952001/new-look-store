"""Rule checks on model answers. Anything that breaks a rule becomes None (unsure)."""
import re
import unicodedata
from typing import Any

from pydantic import BaseModel

FORBIDDEN_WORDS_AR = (
    "خصم", "عرض", "عروض", "تخفيض", "تخفيضات", "أوكازيون", "رخيص", "هدية", "هدايا", "سعر", "جنيه",
    # inflected and sibling forms
    "خصومات", "خصمه", "رخيصة", "أرخص", "أسعار", "سعره", "سعرها", "سعرك", "جنيهات", "جنيها",
    "هديتك", "هديته", "هديتي", "أوكازيونات",
    # the Egyptian sale and price words (Ibrahim, 2026-12-06), and two sibling forms
    "تنزيلات", "أوفر", "اقتصادي", "ببلاش", "مجاني", "مجانًا", "لقطة", "مجانية", "اقتصادية",
)  # fmt: skip
FORBIDDEN_WORDS_EN = (
    "sale", "discount", "discounted", "discounting", "offer", "offered", "offering", "deal",
    "cheap", "cheaper", "cheapest", "cheaply", "gift", "price", "priced", "pricing", "bargain",
    "EGP",
    # Ibrahim, 2026-12-06: "free" also catches "wrinkle-free" and "free size"; that is his call.
    "affordable", "budget", "inexpensive", "clearance", "promo", "promotion", "free",
)  # fmt: skip
FORBIDDEN_CURRENCY_EN = ("LE", "L.E")  # upper case only: "le" is an ordinary string
FORBIDDEN_WORDS = FORBIDDEN_WORDS_AR + FORBIDDEN_WORDS_EN + FORBIDDEN_CURRENCY_EN

# Brand names (Ibrahim, 2026-12-06): a field that names one comes back None, like a forbidden word.
# The prompt still says not to write them; this catches the model when it does. A name that is also
# an ordinary garment or English/Arabic word is left out on purpose: polo/بولو, gap, guess, boss
# alone, mango/مانجو, diesel, concrete, active, columbia, free, dice/دايس (Dice), بربري ("Berber";
# بيربري stays), "de facto" with a space (DeFacto stays as one word), Hugo, Lauren, Waikiki alone.
BRANDS_EN = (
    "Zara", "H&M", "LC Waikiki", "DeFacto", "Massimo Dutti", "Pull&Bear", "Bershka", "Nike",
    "Adidas", "Puma", "Reebok", "Lacoste", "Ralph Lauren", "Tommy Hilfiger", "Calvin Klein",
    "Hugo Boss", "Armani", "Gucci", "Prada", "Versace", "Burberry", "Louis Vuitton",
    "Dolce & Gabbana", "Levi's", "Uniqlo", "Timberland", "Skechers", "Clarks", "New Balance",
    "Under Armour", "Under Armor", "The North Face", "Hackett", "Gant", "Pierre Cardin",
    "Jack & Jones", "Celio", "Benetton",
    # Egyptian
    "Town Team", "Cottonil", "Mobaco", "Ravin", "Andora",
)  # fmt: skip
BRANDS_AR = (
    "زارا", "اتش اند ام", "اتش ام", "ال سي وايكيكي", "ديفاكتو", "دي فاكتو", "ماسيمو دوتي",
    "بول اند بير", "بول بير", "بيرشكا", "نايكي", "نايك", "أديداس", "بوما", "ريبوك", "لاكوست",
    "رالف لورين", "تومي هيلفيغر", "تومي هيلفيجر", "كالفن كلاين", "هوجو بوس", "هيوجو بوس",
    "هوغو بوس", "أرماني", "جوتشي", "غوتشي", "قوتشي", "برادا", "فيرساتشي", "فرزاتشي", "فيرزاتشي",
    "بيربري", "لويس فيتون", "دولتشي اند غابانا", "دولتشي اند جابانا", "دولتشي غابانا",
    "دولتشي جابانا", "ليفايز", "ليفيز", "يونيكلو", "تمبرلاند", "تيمبرلاند", "سكيتشرز", "كلاركس",
    "نيو بالانس", "أندر آرمور", "نورث فيس", "هاكيت", "جانت", "بيير كاردان", "جاك اند جونز",
    "سيليو", "بينيتون",
    # Egyptian
    "تاون تيم", "كوتونيل", "موباكو", "رافين", "أندورا",
)  # fmt: skip


NAME_MAX, DESCRIPTION_MAX, SHORT_MAX = 60, 400, 30

_ARABIC_LETTER = re.compile(r"[ء-يٱ-ۓݐ-ݿﭐ-﷿ﹰ-﻿]")
_LATIN_LETTER = re.compile(r"[A-Za-z]")
_MARKS = re.compile(r"[ـً-ٰٟ]")  # tatweel, diacritics, dagger alef
_ARABIC_WORD = re.compile(r"[ء-ي]+")
_EN_FORBIDDEN = re.compile(
    r"\b(?:" + "|".join(FORBIDDEN_WORDS_EN) + r")s?\b", re.IGNORECASE | re.ASCII
)
_EN_CURRENCY = re.compile(
    r"(?<![A-Za-z])(?:" + "|".join(re.escape(w) for w in FORBIDDEN_CURRENCY_EN) + r")(?![A-Za-z])"
)
_ARABIC_BLOCKS = re.compile(r"[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]")
_PREFIX = re.compile(r"(?:ال|[وفبل])*")  # attached: ال, و, ف, ب, ل (any mix)


def _normalise(word: str) -> str:
    word = _MARKS.sub("", word)
    return word.translate(str.maketrans("أإآٱ", "اااا")).replace("ى", "ي").replace("ة", "ه")


_AR_FORBIDDEN = {_normalise(w) for w in FORBIDDEN_WORDS_AR}
# "بعرض" is a width ("50 cm wide"), so the ب prefix does not make "offer" out of it.
_NO_BA_PREFIX = {"عرض"}
# "أوفر" before a cut or a garment ("أوفر سايز", "أوفر شيرت") is the oversized cut, not "cheaper":
# kept when the next word, normalised, is one of these (Ibrahim, 2026-12-06). Anywhere else it is
# a forbidden word.
OVER_KEPT_BEFORE_AR = (
    "سايز", "سايزد", "تيشيرت", "تي شيرت", "شيرت", "قميص", "كوت", "جاكيت", "جاكت", "هودي",
    "سويتشيرت", "سويت شيرت", "بلوفر", "بنطلون", "جينز", "شورت", "بليزر", "بدلة", "بالطو", "فيست",
)  # fmt: skip
_KEPT_BEFORE = {"اوفر": [tuple(_ARABIC_WORD.findall(_normalise(w))) for w in OVER_KEPT_BEFORE_AR]}


def _has_forbidden_arabic(text: str) -> bool:
    tokens = _ARABIC_WORD.findall(_normalise(text))
    for n, token in enumerate(tokens):
        for i in range(len(token)):
            stem, prefix = token[i:], token[:i]
            if stem not in _AR_FORBIDDEN or not _PREFIX.fullmatch(prefix):
                continue
            if stem in _NO_BA_PREFIX and "ب" in prefix:
                continue
            if stem in _KEPT_BEFORE and any(
                tuple(tokens[n + 1 : n + 1 + len(next_words)]) == next_words
                for next_words in _KEPT_BEFORE[stem]
            ):
                continue
            return True
    return False


def _brand_en(name: str) -> str:
    """A brand as a pattern: any run of spaces between words, & or "and", an optional apostrophe."""
    out = ""
    for ch in name:
        if ch == " ":
            out += r"\s+"
        elif ch == "&":
            out += r"\s*(?:&|and)\s*"
        elif ch == "'":
            out += "['’]?"
        else:
            out += re.escape(ch)
    return out.replace(r"\s+\s*", r"\s*").replace(r"\s*\s+", r"\s*")


_EN_BRAND = re.compile(
    r"\b(?:" + "|".join(_brand_en(b) for b in BRANDS_EN) + r")s?\b", re.IGNORECASE | re.ASCII
)
_AR_BRANDS = {tuple(_ARABIC_WORD.findall(_normalise(b))) for b in BRANDS_AR}


def _has_brand_arabic(text: str) -> bool:
    """Whole normalised words; a name of several words as a phrase. The first word may carry the
    same attached prefixes as a forbidden word (ال, و, ف, ب, ل)."""
    tokens = _ARABIC_WORD.findall(_normalise(text))
    for i, token in enumerate(tokens):
        for head, *rest in _AR_BRANDS:
            if not token.endswith(head) or not _PREFIX.fullmatch(token[: len(token) - len(head)]):
                continue
            if tokens[i + 1 : i + 1 + len(rest)] == rest:
                return True
    return False


def has_brand(text: str) -> bool:
    return bool(_EN_BRAND.search(text)) or _has_brand_arabic(text)


def has_forbidden_word(text: str) -> bool:
    return bool(_EN_FORBIDDEN.search(text) or _EN_CURRENCY.search(text)) or _has_forbidden_arabic(text)


def _script_ok(v: str, arabic: bool) -> bool:
    """Allow-list: every letter is in the field's script; digits, spaces, punctuation are free."""
    wanted = "ARABIC" if arabic else "LATIN"
    seen = False
    for ch in v:
        if unicodedata.category(ch).startswith("L"):
            if not unicodedata.name(ch, "").startswith(wanted):
                return False
            seen = True
        elif not arabic and _ARABIC_BLOCKS.search(ch):
            return False  # Arabic comma, Arabic-Indic digits and the like
    return seen


def _clean(v: Any, *, arabic: bool, max_len: int) -> str | None:
    if not isinstance(v, str):
        return None
    v = v.strip()
    if not v or len(v) > max_len:
        return None
    if not _script_ok(v, arabic):
        return None
    return None if has_forbidden_word(v) or has_brand(v) else v


class Suggestion(BaseModel):
    nameAr: str | None = None
    descriptionAr: str | None = None
    typeKey: str | None = None
    occasions: list[str] = []
    colorNameAr: str | None = None
    nameEn: str | None = None
    descriptionEn: str | None = None
    colorNameEn: str | None = None


class Translation(BaseModel):
    nameEn: str | None = None
    descriptionEn: str | None = None
    materialEn: str | None = None
    colorNamesEn: list[str | None] = []


def clean_suggestion(raw: dict, types: list[str], occasions: list[str]) -> Suggestion:
    """The material is the person's (decision 2026-12-06): a material key from the model is ignored."""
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
        nameEn=en("nameEn", NAME_MAX),
        descriptionEn=en("descriptionEn", DESCRIPTION_MAX),
        colorNameEn=en("colorNameEn", SHORT_MAX),
    )


def _blank(v: str | None) -> bool:
    return v is None or v.strip() == ""


def clean_translation(
    raw: dict,
    *,
    descriptionAr: str | None = None,
    materialAr: str | None = None,
    colorNamesAr: list[str] | None = None,
) -> Translation:
    """No Arabic source means no English: those fields are None. colorNamesEn lines up with
    the Arabic list: same length and order, None where unsure."""
    src = colorNamesAr or []
    got = raw.get("colorNamesEn")
    got = got if isinstance(got, list) else []
    colours = [
        None
        if _blank(src[i])
        else _clean(got[i] if i < len(got) else None, arabic=False, max_len=SHORT_MAX)
        for i in range(len(src))
    ]
    return Translation(
        nameEn=_clean(raw.get("nameEn"), arabic=False, max_len=NAME_MAX),
        descriptionEn=None
        if _blank(descriptionAr)
        else _clean(raw.get("descriptionEn"), arabic=False, max_len=DESCRIPTION_MAX),
        materialEn=None
        if _blank(materialAr)
        else _clean(raw.get("materialEn"), arabic=False, max_len=SHORT_MAX),
        colorNamesEn=colours,
    )
