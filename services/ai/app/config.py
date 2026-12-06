from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ai_base_url: str = "http://localhost:11434/v1"
    ai_model: str = "qwen2.5vl:7b"
    ai_api_key: str | None = None
    ai_timeout_s: float = 120
    ai_token: str = Field(min_length=1)  # required: the service refuses to start without it
    cutout_model: str = "birefnet-general-lite"
    max_upload_mb: int = 15
    # The same switch the worker and the site use: NODE_ENV=production.
    node_env: str = ""

    @model_validator(mode="after")
    def _no_placeholder_token_in_production(self) -> "Settings":
        if self.node_env == "production" and self.ai_token.strip().startswith("change-me"):
            raise ValueError("AI_TOKEN is still the placeholder value; set a real secret")
        return self


@lru_cache
def get_settings() -> Settings:
    """Read lazily (not at import) so importing the app never needs the env."""
    return Settings()  # type: ignore[call-arg]
