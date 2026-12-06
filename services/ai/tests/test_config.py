import pytest
from pydantic import ValidationError

from app.config import Settings


def test_missing_token_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("AI_TOKEN", raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_TOKEN", "t")
    s = Settings(_env_file=None)  # type: ignore[call-arg]
    assert s.ai_base_url == "http://localhost:11434/v1"
    assert s.ai_model == "qwen2.5vl:7b"
    assert s.ai_api_key is None
    assert s.ai_timeout_s == 120
    assert s.cutout_model == "birefnet-general-lite"
    assert s.max_upload_mb == 15


def test_placeholder_token_refused_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    # The worker reads NODE_ENV=production; the service uses the same switch.
    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.setenv("AI_TOKEN", "change-me-ai")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]
    monkeypatch.setenv("AI_TOKEN", "a-real-secret")
    assert Settings(_env_file=None).ai_token == "a-real-secret"  # type: ignore[call-arg]
    monkeypatch.setenv("NODE_ENV", "development")
    monkeypatch.setenv("AI_TOKEN", "change-me-ai")
    assert Settings(_env_file=None).ai_token == "change-me-ai"  # type: ignore[call-arg]


def test_empty_token_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    # compose passes AI_TOKEN through as an empty string when .env has none
    monkeypatch.setenv("AI_TOKEN", "")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]
