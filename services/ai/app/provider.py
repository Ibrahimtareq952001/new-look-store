import base64
import json
from typing import Any, Protocol

import httpx

from app.config import Settings


class ProviderError(Exception):
    pass


class ProviderTimeout(ProviderError):
    pass


class ProviderBadOutput(ProviderError):
    pass


class VisionProvider(Protocol):
    async def complete_json(
        self, system: str, user: str, images: list[bytes], schema: dict
    ) -> dict: ...


class OpenAICompatProvider:
    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self._s = settings
        self._client = client

    async def complete_json(
        self, system: str, user: str, images: list[bytes], schema: dict
    ) -> dict:
        content: list[dict[str, Any]] = [{"type": "text", "text": user}]
        for img in images:
            b64 = base64.b64encode(img).decode()
            content.append(
                {"type": "image_url", "image_url": {"url": f"data:image/webp;base64,{b64}"}}
            )
        body = {
            "model": self._s.ai_model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": content},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "answer", "schema": schema, "strict": True},
            },
            "temperature": 0.2,
        }
        headers = {"Authorization": f"Bearer {self._s.ai_api_key}"} if self._s.ai_api_key else {}
        try:
            resp = await self._client.post(
                f"{self._s.ai_base_url.rstrip('/')}/chat/completions",
                json=body,
                headers=headers,
                timeout=self._s.ai_timeout_s,
            )
            resp.raise_for_status()
        except httpx.TimeoutException as e:
            raise ProviderTimeout(str(e)) from e
        except httpx.HTTPError as e:
            raise ProviderError(str(e)) from e
        try:
            out = json.loads(resp.json()["choices"][0]["message"]["content"])
        except (ValueError, KeyError, IndexError, TypeError) as e:
            raise ProviderBadOutput("reply is not JSON") from e
        if not isinstance(out, dict):
            raise ProviderBadOutput("reply is not a JSON object")
        return out


class FakeProvider:
    """Returns the queued answers in order; an Exception answer is raised."""

    def __init__(self, answers: list[dict | Exception]) -> None:
        self._answers = list(answers)
        self.calls: list[tuple[str, str, list[bytes], dict]] = []

    async def complete_json(
        self, system: str, user: str, images: list[bytes], schema: dict
    ) -> dict:
        self.calls.append((system, user, images, schema))
        answer = self._answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer
