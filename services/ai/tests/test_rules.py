import pytest

from app.rules import BRANDS_AR, BRANDS_EN, FORBIDDEN_WORDS, clean_suggestion, clean_translation

TYPES = ["shirt", "trousers"]
OCC = ["WORK", "WEDDINGS", "CASUAL", "WINTER"]

GOOD = {
    "nameAr": "قميص كلاسيك قطن",
    "descriptionAr": "قميص بقصة مستقيمة. مناسب للشغل.",
    "typeKey": "shirt",
    "occasions": ["WORK"],
    "colorNameAr": "أزرق",
    "nameEn": "Classic cotton shirt",
    "descriptionEn": "A straight-cut shirt. Good for the office.",
    "colorNameEn": "Blue",
}


def clean(**over):
    return clean_suggestion({**GOOD, **over}, TYPES, OCC)


def test_a_material_the_model_sends_is_dropped() -> None:
    s = clean(materialAr="قطن", materialEn="Cotton")
    assert s.model_dump() == GOOD
    assert "materialAr" not in s.model_dump() and "materialEn" not in s.model_dump()


def test_good_answer_passes_through() -> None:
    s = clean()
    assert s.model_dump() == GOOD


def test_english_in_arabic_field_is_dropped() -> None:
    s = clean(nameAr="Classic shirt")
    assert s.nameAr is None
    assert s.descriptionAr == GOOD["descriptionAr"]
    assert s.nameEn == GOOD["nameEn"]


def test_arabic_field_needs_an_arabic_letter() -> None:
    assert clean(nameAr="123 - 45").nameAr is None


def test_arabic_field_with_digits_and_punctuation_is_kept() -> None:
    assert clean(nameAr="قميص 2 جيب، كلاسيك").nameAr == "قميص 2 جيب، كلاسيك"


def test_size_letters_in_arabic_field_are_dropped() -> None:
    assert clean(descriptionAr="قميص مقاس XL").descriptionAr is None


def test_arabic_in_english_field_is_dropped() -> None:
    s = clean(nameEn="قميص shirt")
    assert s.nameEn is None
    assert s.nameAr == GOOD["nameAr"]


def test_english_field_needs_a_latin_letter() -> None:
    assert clean(nameEn="100").nameEn is None

def test_english_field_with_digits_is_kept() -> None:
    assert clean(descriptionEn="Two-pocket shirt, size M.").descriptionEn is not None


def test_type_not_in_list_is_dropped() -> None:
    assert clean(typeKey="spaceship").typeKey is None
    assert clean(typeKey="trousers").typeKey == "trousers"


def test_unknown_occasion_is_dropped() -> None:
    assert clean(occasions=["WORK", "PARTY"]).occasions == ["WORK"]


def test_occasions_are_deduplicated_in_order() -> None:
    assert clean(occasions=["WINTER", "WORK", "WINTER"]).occasions == ["WINTER", "WORK"]


def test_occasions_not_a_list_is_empty() -> None:
    assert clean(occasions="WORK").occasions == []
    assert clean(occasions=None).occasions == []


@pytest.mark.parametrize(
    ("field", "text"),
    [
        ("nameAr", "قميص بسعر رخيص"),
        ("nameEn", "Great gift"),
        ("descriptionAr", "عرض خاص"),
        ("descriptionAr", "خصم كبير على القميص"),
        ("descriptionAr", "العروض مستمرة"),
        ("descriptionAr", "قميص هدية جميلة"),
        ("descriptionAr", "قميص هديه جميلة"),
        ("descriptionAr", "أوكازيون الشتاء"),
        ("descriptionAr", "اوكازيون الشتاء"),
        ("descriptionAr", "تخفيضات الصيف"),
        ("descriptionAr", "بالجنيه المصري"),
        ("descriptionAr", "هدايا للعيد"),
        ("descriptionAr", "قميص ـرخـيصـ"),
        ("descriptionEn", "On SALE now"),
        ("descriptionEn", "Big Discount today"),
        ("descriptionEn", "Special offers"),
        ("descriptionEn", "A good deal."),
        ("descriptionEn", "Only 500 EGP"),
        ("descriptionEn", "Best price"),
        ("descriptionEn", "Not cheap-looking, but cheap"),
    ],
)
def test_forbidden_words_drop_the_field(field: str, text: str) -> None:
    out = clean(**{field: text})
    assert getattr(out, field) is None


@pytest.mark.parametrize(
    ("field", "text"),
    [
        ("descriptionEn", "Ideal for work"),
        ("descriptionEn", "Wholesale-grade, a priceless look? no: a pricey one"),
        ("descriptionEn", "Resale value, offside, giftedness"),
        ("descriptionAr", "قميص بعرض 50 سم"),
        ("descriptionAr", "قميص مريح للشغل"),
        ("descriptionAr", "سعيد بالخصوصية"),
    ],
)
def test_lookalike_words_are_kept(field: str, text: str) -> None:
    assert getattr(clean(**{field: text}), field) == text


def test_forbidden_word_list_is_the_brief_list() -> None:
    assert {"خصم", "عرض", "عروض", "تخفيض", "تخفيضات", "أوكازيون", "رخيص", "هدية", "هدايا", "سعر", "جنيه"} <= set(FORBIDDEN_WORDS)
    assert {"sale", "discount", "offer", "deal", "cheap", "gift", "price", "EGP"} <= set(FORBIDDEN_WORDS)


# Brands are filtered after the model (Ibrahim, 2026-12-06; replaces ruling B3, prompt only).
@pytest.mark.parametrize(
    ("field", "text"),
    [
        ("nameAr", "قميص زارا"),
        ("nameEn", "Lacoste polo shirt"),
        ("nameEn", "Ralph Lauren shirt"),
        ("descriptionEn", "In the style of RALPH   LAUREN."),
        ("nameAr", "تيشيرت تاون تيم"),
        ("descriptionAr", "قميص بلاكوست الأصلي"),
        ("descriptionAr", "قميص واديداس"),
        ("descriptionAr", "شبه أديداس"),
        ("descriptionAr", "قميص جوتشى"),
        ("descriptionAr", "قميص ال سي وايكيكي"),
        ("descriptionAr", "قميص إل سى وايكيكى"),
        ("nameEn", "H&M shirt"),
        ("nameEn", "Pull&Bear jacket"),
        ("nameEn", "Levi's jeans"),
        ("nameEn", "Dolce & Gabbana blazer"),
        ("nameEn", "Hugo Boss suit"),
        ("nameEn", "Nike shirt"),
        ("nameEn", "LC Waikiki shirt"),
        ("colorNameEn", "Zara blue"),
    ],
)
def test_brand_names_drop_the_field(field: str, text: str) -> None:
    assert getattr(clean(**{field: text}), field) is None


@pytest.mark.parametrize(
    ("field", "text"),
    [
        ("nameAr", "تيشيرت بولو"),
        ("nameEn", "Polo shirt"),
        ("descriptionEn", "A boss of a jacket, the de facto office shirt"),
        ("descriptionEn", "Mango-coloured, active wear, a gap at the collar"),
        ("descriptionAr", "قميص لون مانجو"),
        ("descriptionAr", "قميص كوتون"),
    ],
)
def test_ordinary_words_that_are_also_brands_are_kept(field: str, text: str) -> None:
    assert getattr(clean(**{field: text}), field) == text


def test_brand_lists_name_the_brief_brands() -> None:
    assert {"Zara", "Lacoste", "Ralph Lauren", "Town Team", "Cottonil", "Mobaco"} <= set(BRANDS_EN)
    assert {"زارا", "لاكوست", "تاون تيم", "كوتونيل", "موباكو"} <= set(BRANDS_AR)
    for ordinary in ("Polo", "Gap", "Guess", "Boss", "Mango", "Diesel", "Concrete", "Active", "Columbia", "Free"):
        assert ordinary not in BRANDS_EN
    assert "بولو" not in BRANDS_AR and "مانجو" not in BRANDS_AR


def test_a_translation_with_a_brand_drops_that_field() -> None:
    t = clean_translation(
        {
            "nameEn": "Adidas track jacket",
            "descriptionEn": "A jacket with a zip.",
            "materialEn": "Lacoste pique",
            "colorNamesEn": ["Navy", "Burberry beige"],
        },
        descriptionAr="جاكيت بسوستة",
        materialAr="بيكيه",
        colorNamesAr=["كحلي", "بيج"],
    )
    assert t.nameEn is None
    assert t.descriptionEn == "A jacket with a zip."
    assert t.materialEn is None
    assert t.colorNamesEn == ["Navy", None]


def test_long_name_is_dropped() -> None:
    assert clean(nameAr="ق" * 61).nameAr is None
    assert clean(nameAr="ق" * 60).nameAr == "ق" * 60
    assert clean(nameEn="a" * 61).nameEn is None


def test_other_length_limits() -> None:
    assert clean(descriptionAr="ق" * 401).descriptionAr is None
    assert clean(descriptionAr="ق" * 400).descriptionAr is not None
    assert clean(colorNameAr="ق" * 31).colorNameAr is None
    assert clean(colorNameEn="a" * 31).colorNameEn is None


def test_spaces_are_trimmed_and_blank_is_none() -> None:
    assert clean(nameAr="  قميص  ").nameAr == "قميص"
    assert clean(nameAr="   ").nameAr is None


def test_null_and_non_string_values_are_none() -> None:
    s = clean(nameAr=None, typeKey=["shirt"])
    assert s.nameAr is None and s.typeKey is None


def test_missing_keys_are_none() -> None:
    s = clean_suggestion({}, TYPES, OCC)
    assert s.nameAr is None and s.occasions == []


def test_translation_is_cleaned_with_the_same_rules() -> None:
    t = clean_translation(
        {
            "nameEn": " Cotton shirt ",
            "descriptionEn": "قميص",
            "materialEn": "Cotton",
            "colorNamesEn": ["Blue", "Special offer", "أزرق", 3],
        },
        descriptionAr="قميص",
        materialAr="قطن",
        colorNamesAr=["أ", "ب", "ج", "د"],
    )
    assert t.nameEn == "Cotton shirt"
    assert t.descriptionEn is None
    assert t.materialEn == "Cotton"
    assert t.colorNamesEn == ["Blue", None, None, None]


def test_translation_colours_align_with_the_input_count() -> None:
    def t(got, n):
        return clean_translation({"colorNamesEn": got}, colorNamesAr=["ل"] * n).colorNamesEn

    assert t(["Blue"], 3) == ["Blue", None, None]
    assert t(["A", "B", "C"], 1) == ["A"]
    assert t("Blue", 2) == [None, None]


def test_translation_without_arabic_source_is_none() -> None:
    t = clean_translation(
        {"descriptionEn": "Nice", "materialEn": "Cotton", "colorNamesEn": ["Blue", "Red"]},
        descriptionAr=None,
        materialAr="",
        colorNamesAr=["", "أحمر"],
    )
    assert t.descriptionEn is None and t.materialEn is None
    assert t.colorNamesEn == [None, "Red"]


@pytest.mark.parametrize("text", ["قميص 棉", "قميص Хлопок", "قميص é", "قميص ア"])
def test_arabic_field_allows_only_arabic_letters(text: str) -> None:
    assert clean(nameAr=text).nameAr is None


@pytest.mark.parametrize("text", ["Хлопок a", "Cotton 棉", "Cotton ق", "Blue، navy", "Shirt ٣"])
def test_english_field_allows_only_latin_letters(text: str) -> None:
    assert clean(nameEn=text).nameEn is None


def test_latin_extended_letters_are_english() -> None:
    assert clean(nameEn="Café shirt").nameEn == "Café shirt"


@pytest.mark.parametrize(
    ("field", "text"),
    [
        ("descriptionAr", "قميص رخيصة"),
        ("descriptionAr", "أرخص قميص"),
        ("descriptionAr", "أسعار مناسبة"),
        ("descriptionAr", "خصومات الصيف"),
        ("descriptionAr", "سعره ٣٠٠"),
        ("descriptionAr", "بالجنيهات"),
        ("descriptionAr", "هديتك جاهزة"),
        ("descriptionAr", "أوكازيونات الصيف"),
        ("descriptionEn", "discounted shirt"),
        ("descriptionEn", "cheaper than most"),
        ("descriptionEn", "the cheapest one"),
        ("descriptionEn", "fairly priced"),
        ("descriptionEn", "pricing on request"),
        ("descriptionEn", "special offerings"),
        ("descriptionEn", "a bargain"),
        ("descriptionEn", "500 LE"),
        ("descriptionEn", "500 L.E"),
        ("descriptionEn", "500 EGP"),
    ],
)
def test_inflected_forbidden_forms_drop_the_field(field: str, text: str) -> None:
    assert getattr(clean(**{field: text}), field) is None


def test_lowercase_le_is_not_currency() -> None:
    assert clean(nameEn="Le Marais shirt").nameEn == "Le Marais shirt"


# The Egyptian sale and price words (Ibrahim, 2026-12-06): one case per word, each nulling its field.
@pytest.mark.parametrize(
    ("field", "text"),
    [
        ("descriptionAr", "تنزيلات الشتا"),
        ("descriptionAr", "قميص أوفر"),
        ("descriptionAr", "قميص اقتصادي"),
        ("descriptionAr", "تاخده ببلاش"),
        ("descriptionAr", "شحن مجاني"),
        ("descriptionAr", "الشحن مجانًا"),
        ("descriptionAr", "الشحن مجانا"),
        ("descriptionAr", "القميص ده لقطة"),
        ("nameAr", "قميص اقتصادي"),
        ("descriptionEn", "An affordable shirt"),
        ("descriptionEn", "A budget shirt"),
        ("descriptionEn", "An inexpensive shirt"),
        ("descriptionEn", "Clearance shirt"),
        ("descriptionEn", "Promo shirt"),
        ("descriptionEn", "On promotion"),
        ("descriptionEn", "Free shipping"),
        ("nameEn", "Wrinkle-free shirt"),
        ("nameEn", "Promos"),
    ],
)
def test_sale_and_price_words_drop_the_field(field: str, text: str) -> None:
    assert getattr(clean(**{field: text}), field) is None


def test_sale_and_price_words_are_in_the_list() -> None:
    assert {"تنزيلات", "أوفر", "اقتصادي", "ببلاش", "مجاني", "مجانًا", "لقطة"} <= set(FORBIDDEN_WORDS)
    assert {"affordable", "budget", "inexpensive", "clearance", "promo", "promotion", "free"} <= set(
        FORBIDDEN_WORDS
    )


def test_oversize_is_a_cut_not_a_price() -> None:
    assert clean(descriptionAr="تيشيرت أوفر سايز").descriptionAr == "تيشيرت أوفر سايز"


# Ibrahim, 2026-12-06 (follow-up): أوفر is kept before سايز/سايزد or a garment word, nowhere else.
@pytest.mark.parametrize(
    "text",
    [
        "قميص أوفر شيرت",
        "جاكيت أوفر كوت",
        "تيشيرت أوفر سايزد",
        "تيشيرت اوفر سايز",
        "أوفر تي شيرت قطن",
        "أوفر سويت شيرت",
        "أوفر هودي",
        "بنطلون أوفر جينز",
    ],
)
def test_over_before_a_cut_or_garment_is_kept(text: str) -> None:
    assert clean(descriptionAr=text).descriptionAr == text


@pytest.mark.parametrize(
    "text", ["سعر أوفر", "عرض أوفر", "اختيار أوفر", "أوفر بكتير من غيره", "قميص أوفر", "أوفر تي"]
)
def test_over_anywhere_else_is_nulled(text: str) -> None:
    assert clean(descriptionAr=text).descriptionAr is None
