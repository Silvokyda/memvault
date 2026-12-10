"""Input limits and auth edge cases. These run without a database."""

import pytest

from memvault import service
from memvault.auth import token_is_valid
from tests.conftest import TEST_TOKEN


def test_token_valid():
    assert token_is_valid(f"Bearer {TEST_TOKEN}")
    assert token_is_valid(f"bearer {TEST_TOKEN}")


@pytest.mark.parametrize(
    "header", [None, "", "Bearer", "Bearer wrong", f"Basic {TEST_TOKEN}", "Bearer tést-token"]
)
def test_token_invalid_never_raises(header):
    assert token_is_valid(header) is False


@pytest.mark.parametrize(
    "kwargs",
    [
        {"content": "x" * (service.MAX_CONTENT_CHARS + 1)},
        {"content": "ok", "source": "s" * (service.MAX_SOURCE_CHARS + 1)},
        {"content": "ok", "tags": ["t" * (service.MAX_TAG_CHARS + 1)]},
        {"content": "ok", "tags": [f"t{i}" for i in range(service.MAX_TAGS + 1)]},
        {"content": "ok", "meta": {"k": "v" * service.MAX_META_CHARS}},
        {"content": "ok", "project": "p" * (service.MAX_PROJECT_CHARS + 1)},
    ],
)
def test_save_memory_rejects_oversized_input(kwargs):
    # Validation runs before any database access, so no session is needed.
    args = {"project": "p", **kwargs}
    with pytest.raises(ValueError):
        service.save_memory(None, **args)


def test_search_rejects_oversized_query():
    with pytest.raises(ValueError):
        service.search(None, project="p", query="q" * (service.MAX_QUERY_CHARS + 1))
