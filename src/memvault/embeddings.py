"""Embedding providers.

* hash   - offline feature hashing of words and character trigrams. Zero setup, lexical only.
           Good for development, tests and CI; use a real model for meaningful semantic search.
* openai - any OpenAI-compatible /embeddings endpoint (OpenAI, Together, LiteLLM, vLLM...).
* ollama - a local Ollama server.
"""

from __future__ import annotations

import hashlib
import math
import re
from functools import lru_cache
from typing import Protocol

import httpx

from memvault.config import Settings, get_settings

_WORD = re.compile(r"[a-z0-9]+")


class Embedder(Protocol):
    dim: int

    def embed(self, texts: list[str]) -> list[list[float]]: ...


def _normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    return [v / norm for v in vec] if norm else vec


class HashEmbedder:
    def __init__(self, dim: int):
        self.dim = dim

    def _features(self, text: str) -> list[str]:
        words = _WORD.findall(text.lower())
        grams = [w[i : i + 3] for w in words if len(w) > 3 for i in range(len(w) - 2)]
        return [f"w:{w}" for w in words] + [f"g:{g}" for g in grams]

    def embed(self, texts: list[str]) -> list[list[float]]:
        out = []
        for text in texts:
            vec = [0.0] * self.dim
            for feat in self._features(text):
                digest = hashlib.blake2b(feat.encode(), digest_size=8).digest()
                idx = int.from_bytes(digest[:4], "little") % self.dim
                sign = 1.0 if digest[4] & 1 else -1.0
                vec[idx] += sign * (2.0 if feat.startswith("w:") else 0.5)
            out.append(_normalize(vec))
        return out


class OpenAIEmbedder:
    def __init__(self, settings: Settings):
        if not settings.openai_api_key:
            raise ValueError("MEMVAULT_OPENAI_API_KEY is required for the openai provider")
        self.dim = settings.embedding_dim
        self._settings = settings

    def embed(self, texts: list[str]) -> list[list[float]]:
        s = self._settings
        payload = {"model": s.openai_embedding_model, "input": texts}
        if s.openai_embedding_model.startswith("text-embedding-3"):
            payload["dimensions"] = self.dim
        resp = httpx.post(
            f"{s.openai_base_url.rstrip('/')}/embeddings",
            headers={"Authorization": f"Bearer {s.openai_api_key}"},
            json=payload,
            timeout=30,
        )
        resp.raise_for_status()
        data = sorted(resp.json()["data"], key=lambda d: d["index"])
        return [_check_dim(d["embedding"], self.dim) for d in data]


class OllamaEmbedder:
    def __init__(self, settings: Settings):
        self.dim = settings.embedding_dim
        self._settings = settings

    def embed(self, texts: list[str]) -> list[list[float]]:
        s = self._settings
        resp = httpx.post(
            f"{s.ollama_url.rstrip('/')}/api/embed",
            json={"model": s.ollama_model, "input": texts},
            timeout=60,
        )
        resp.raise_for_status()
        return [_check_dim(v, self.dim) for v in resp.json()["embeddings"]]


def _check_dim(vec: list[float], dim: int) -> list[float]:
    if len(vec) != dim:
        raise ValueError(
            f"Embedding has {len(vec)} dimensions but MEMVAULT_EMBEDDING_DIM is {dim}. "
            "Set them to match before running migrations."
        )
    return vec


@lru_cache
def get_embedder() -> Embedder:
    s = get_settings()
    if s.embedding_provider == "openai":
        return OpenAIEmbedder(s)
    if s.embedding_provider == "ollama":
        return OllamaEmbedder(s)
    return HashEmbedder(s.embedding_dim)


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=True))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0
