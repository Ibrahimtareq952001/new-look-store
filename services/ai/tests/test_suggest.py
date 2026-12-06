import asyncio
import base64
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.provider import FakeProvider, ProviderBadOutput, ProviderTimeout
from app.suggest import get_provider

AUTH = {"Authorization": "Bearer test-token"}
IMG = base64.b64encode(b"webp-bytes").decode()
BODY = {
    "images": [IMG],
    "types": [{"key": "shirt", "nameAr": "قميص"}, {"key": "trousers", "nameAr": "بنطلون"}],
    "occasions": ["WORK", "WEDDINGS", "CASUAL", "WINTER"],
}
GOOD = {
    "nameAr": "قميص كلاسيك قطن",
    "descriptionAr": "قميص بقصة مستقيمة.",
    "typeKey": "shirt",
    "occasions": ["WORK"],
    "colorNameAr": "أزرق",
    "nameEn": "Classic cotton shirt",
    "descriptionEn": None,
    "colorNameEn": "Blue",
}


class SlowProvider:
    def __init__(self) -> None:
        self.calls = 0

    async def complete_json(self, system, user, images, schema):
        self.calls += 1
        await asyncio.sleep(5)
        return {}


def use(provider) -> None:
    app.dependency_overrides[get_provider] = lambda: provider


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_suggest_returns_the_cleaned_suggestion(client: TestClient) -> None:
    fake = FakeProvider([{**GOOD, "nameAr": "Classic shirt", "occasions": ["WORK", "PARTY"]}])
    use(fake)
    r = client.post("/suggest", json=BODY, headers=AUTH)
    assert r.status_code == 200
    s = r.json()["suggestion"]
    assert s["nameAr"] is None
    assert s["occasions"] == ["WORK"]
    assert s["typeKey"] == "shirt"
    system, user, images, schema = fake.calls[0]
    assert images == [b"webp-bytes"]
    assert "قميص" in user and "shirt" in user
    assert set(schema["properties"]) == set(GOOD)
    assert "typeKey" in system


def test_invalid_twice_is_502_bad_output(client: TestClient) -> None:
    fake = FakeProvider([ProviderBadOutput("x"), ProviderBadOutput("y")])
    use(fake)
    r = client.post("/suggest", json=BODY, headers=AUTH)
    assert r.status_code == 502 and r.json() == {"error": "bad_output"}
    assert len(fake.calls) == 2


def test_invalid_then_valid_is_used(client: TestClient) -> None:
    use(FakeProvider([ProviderBadOutput("x"), GOOD]))
    r = client.post("/suggest", json=BODY, headers=AUTH)
    assert r.status_code == 200 and r.json()["suggestion"]["nameAr"] == GOOD["nameAr"]


def test_timeout_is_504_and_not_retried(client: TestClient) -> None:
    fake = FakeProvider([ProviderTimeout("slow"), GOOD])
    use(fake)
    r = client.post("/suggest", json=BODY, headers=AUTH)
    assert r.status_code == 504 and r.json() == {"error": "timeout"}
    assert len(fake.calls) == 1


def test_no_retry_when_less_than_one_timeout_of_budget_is_left(client: TestClient) -> None:
    fake = FakeProvider([ProviderBadOutput("x"), GOOD])
    use(fake)
    r = client.post("/suggest", json={**BODY, "deadline_s": 10}, headers=AUTH)
    assert r.status_code == 502 and r.json() == {"error": "bad_output"}
    assert len(fake.calls) == 1


def test_retry_when_budget_is_enough(client: TestClient) -> None:
    fake = FakeProvider([ProviderBadOutput("x"), GOOD])
    use(fake)
    r = client.post("/suggest", json={**BODY, "deadline_s": 1000}, headers=AUTH)
    assert r.status_code == 200
    assert len(fake.calls) == 2


def test_a_call_past_the_cap_is_504(client: TestClient) -> None:
    slow = SlowProvider()
    use(slow)
    r = client.post("/suggest", json={**BODY, "deadline_s": 0.05}, headers=AUTH)
    assert r.status_code == 504 and r.json() == {"error": "timeout"}
    assert slow.calls == 1


def test_no_budget_left_is_504_without_calling(client: TestClient) -> None:
    fake = FakeProvider([GOOD])
    use(fake)
    r = client.post("/suggest", json={**BODY, "deadline_s": 0}, headers=AUTH)
    assert r.status_code == 504 and fake.calls == []


def test_other_provider_failure_is_503_unavailable(client: TestClient) -> None:
    from app.provider import ProviderError

    use(FakeProvider([ProviderError("down")]))
    r = client.post("/suggest", json=BODY, headers=AUTH)
    assert r.status_code == 503 and r.json() == {"error": "unavailable"}


@pytest.mark.parametrize(
    "patch",
    [
        {"images": []},
        {"images": [IMG] * 4},
        {"images": ["not base64!!"]},
        {"occasions": ["PARTY"]},
        {"types": [{"slug": "shirt", "nameAr": "قميص"}]},
    ],
)
def test_bad_request_is_422(client: TestClient, patch: dict) -> None:
    use(FakeProvider([GOOD]))
    assert client.post("/suggest", json={**BODY, **patch}, headers=AUTH).status_code == 422


def test_suggest_never_answers_with_a_material(client: TestClient) -> None:
    fake = FakeProvider([{**GOOD, "materialAr": "قطن", "materialEn": "Cotton"}])
    use(fake)
    r = client.post("/suggest", json=BODY, headers=AUTH)
    assert r.status_code == 200
    s = r.json()["suggestion"]
    assert not [k for k in s if "material" in k.lower()]


def test_the_prompt_and_the_schema_have_no_material() -> None:
    from app.suggest import SUGGEST_SCHEMA, SUGGEST_SYSTEM

    assert "material" not in SUGGEST_SYSTEM.lower()
    assert not [k for k in SUGGEST_SCHEMA["properties"] if "material" in k.lower()]
    assert not [k for k in SUGGEST_SCHEMA["required"] if "material" in k.lower()]


TR_BODY = {
    "nameAr": "قميص كلاسيك",
    "descriptionAr": "قميص مريح.",
    "materialAr": "قطن",
    "colorNamesAr": ["أزرق", "أسود"],
}


def test_translate_cleans_like_suggest(client: TestClient) -> None:
    fake = FakeProvider(
        [
            {
                "nameEn": "Classic shirt",
                "descriptionEn": "On sale now",
                "materialEn": "Cotton",
                "colorNamesEn": ["Blue", "قميص"],
            }
        ]
    )
    use(fake)
    r = client.post("/translate", json=TR_BODY, headers=AUTH)
    assert r.status_code == 200
    assert r.json() == {
        "nameEn": "Classic shirt",
        "descriptionEn": None,
        "materialEn": "Cotton",
        "colorNamesEn": ["Blue", None],
    }
    assert fake.calls[0][2] == []
    assert "قميص كلاسيك" in fake.calls[0][1]


def test_translate_nulls_and_empty_colours(client: TestClient) -> None:
    use(FakeProvider([{"nameEn": "Shirt", "descriptionEn": None, "materialEn": None, "colorNamesEn": []}]))
    r = client.post("/translate", json={"nameAr": "قميص", "colorNamesAr": []}, headers=AUTH)
    assert r.status_code == 200 and r.json()["colorNamesEn"] == []


def test_translate_errors(client: TestClient) -> None:
    use(FakeProvider([ProviderBadOutput("x"), ProviderBadOutput("y")]))
    assert client.post("/translate", json=TR_BODY, headers=AUTH).json() == {"error": "bad_output"}
    use(FakeProvider([ProviderTimeout("t")]))
    assert client.post("/translate", json=TR_BODY, headers=AUTH).status_code == 504


def test_translate_provider_failure_is_503(client: TestClient) -> None:
    from app.provider import ProviderError

    use(FakeProvider([ProviderError("down")]))
    r = client.post("/translate", json=TR_BODY, headers=AUTH)
    assert r.status_code == 503 and r.json() == {"error": "unavailable"}


def test_translate_invents_nothing_without_an_arabic_source(client: TestClient) -> None:
    use(
        FakeProvider(
            [
                {
                    "nameEn": "Shirt",
                    "descriptionEn": "A nice shirt.",
                    "materialEn": "Cotton",
                    "colorNamesEn": ["Blue", "Black", "Grey"],
                }
            ]
        )
    )
    body = {"nameAr": "قميص", "descriptionAr": None, "materialAr": "  ", "colorNamesAr": ["أزرق", " ", "رمادي"]}
    r = client.post("/translate", json=body, headers=AUTH)
    assert r.json() == {
        "nameEn": "Shirt",
        "descriptionEn": None,
        "materialEn": None,
        "colorNamesEn": ["Blue", None, "Grey"],
    }
