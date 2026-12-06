import json

import httpx
import pytest

from app.config import Settings
from app.provider import (
    FakeProvider,
    OpenAICompatProvider,
    ProviderBadOutput,
    ProviderTimeout,
)

SCHEMA = {"type": "object", "properties": {"a": {"type": "string"}}}


def _settings(**kw: object) -> Settings:
    return Settings(_env_file=None, ai_token="t", ai_model="m", ai_base_url="http://ai/v1", **kw)  # type: ignore[call-arg]


def _provider(handler, **kw: object) -> OpenAICompatProvider:
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return OpenAICompatProvider(_settings(**kw), client)


def _ok(request: httpx.Request) -> httpx.Response:
    return httpx.Response(200, json={"choices": [{"message": {"content": '{"a": "x"}'}}]})


async def test_request_shape() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return _ok(request)

    out = await _provider(handler).complete_json("sys", "usr", [b"one", b"two"], SCHEMA)
    assert out == {"a": "x"}
    req = seen[0]
    assert str(req.url) == "http://ai/v1/chat/completions"
    assert "authorization" not in req.headers
    body = json.loads(req.content)
    assert body["model"] == "m"
    assert body["temperature"] == 0.2
    assert body["response_format"] == {
        "type": "json_schema",
        "json_schema": {"name": "answer", "schema": SCHEMA, "strict": True},
    }
    assert body["messages"][0] == {"role": "system", "content": "sys"}
    parts = body["messages"][1]["content"]
    assert parts[0] == {"type": "text", "text": "usr"}
    urls = [p["image_url"]["url"] for p in parts if p["type"] == "image_url"]
    assert len(urls) == 2
    assert all(u.startswith("data:image/webp;base64,") for u in urls)


async def test_key_is_sent_when_set() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return _ok(request)

    await _provider(handler, ai_api_key="sekret").complete_json("s", "u", [], SCHEMA)
    assert seen[0].headers["authorization"] == "Bearer sekret"


async def test_timeout_raises_provider_timeout() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(ProviderTimeout):
        await _provider(handler).complete_json("s", "u", [], SCHEMA)


async def test_non_json_raises_bad_output() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"choices": [{"message": {"content": "not json"}}]})

    with pytest.raises(ProviderBadOutput):
        await _provider(handler).complete_json("s", "u", [], SCHEMA)


async def test_fake_provider_returns_then_raises() -> None:
    fake = FakeProvider([{"a": "1"}, ProviderTimeout()])
    assert await fake.complete_json("s", "u", [], SCHEMA) == {"a": "1"}
    with pytest.raises(ProviderTimeout):
        await fake.complete_json("s", "u", [], SCHEMA)
