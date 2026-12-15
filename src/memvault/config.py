"""Runtime configuration, read from environment variables prefixed with MEMVAULT_."""

from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="MEMVAULT_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://memvault:memvault@localhost:5432/memvault"

    # Auth. A token is required unless allow_no_auth is explicitly enabled (local dev only).
    api_token: str = ""
    allow_no_auth: bool = False

    # Host headers accepted by the MCP endpoint (DNS-rebinding protection).
    # Comma-separated in the environment; add your domain when deploying.
    allowed_hosts: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["localhost", "localhost:*", "127.0.0.1", "127.0.0.1:*"]
    )

    # OAuth for hosted MCP clients that cannot send a static bearer token (e.g. ChatGPT).
    # Signing in requires MEMVAULT_API_TOKEN, so OAuth adds no other way in.
    oauth_enabled: bool = True
    # Public base URL, e.g. https://memvault.example.com. Unset = derived from each request.
    public_url: str = ""
    # Hosts OAuth clients may redirect to (https only, plus http on loopback addresses).
    oauth_redirect_hosts: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["chatgpt.com", "chat.openai.com", "claude.ai", "claude.com"]
    )

    # Embeddings. Changing provider or dimension after data exists requires re-embedding.
    embedding_provider: Literal["hash", "openai", "ollama"] = "hash"
    embedding_dim: int = 384
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_embedding_model: str = "text-embedding-3-small"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "nomic-embed-text"

    # Retrieval behaviour.
    # Cosine similarity above which a new memory is flagged as a possible conflict.
    # Unset = 0.45 for the lexical hash embedder, 0.75 for real embedding models.
    conflict_threshold: float | None = None
    context_token_budget: int = 2000
    proposed_weight: float = 0.85

    @property
    def effective_conflict_threshold(self) -> float:
        if self.conflict_threshold is not None:
            return self.conflict_threshold
        return 0.45 if self.embedding_provider == "hash" else 0.75

    @field_validator("allowed_hosts", "oauth_redirect_hosts", mode="before")
    @classmethod
    def _split_hosts(cls, value):
        if isinstance(value, str):
            return [h.strip() for h in value.split(",") if h.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
