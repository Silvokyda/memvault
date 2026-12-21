import pytest

from memvault import service
from tests.conftest import requires_db


def test_import_rejects_too_many_memories():
    items = [{"project": "p", "content": "x"}] * (service.MAX_IMPORT_MEMORIES + 1)
    with pytest.raises(ValueError, match="at most"):
        service.import_memories(None, items)


def test_import_reports_which_memory_is_invalid():
    items = [{"project": "p", "content": "ok"}, {"project": "p", "content": "   "}]
    with pytest.raises(ValueError, match="memory #2"):
        service.import_memories(None, items)


@requires_db
def test_export_import_round_trip(client, auth):
    old = client.post(
        "/api/memories", json={"project": "src", "content": "DB is MySQL 8"}, headers=auth
    ).json()["memory"]["id"]
    client.post(
        "/api/memories",
        json={"project": "src", "content": "DB is PostgreSQL 16", "supersedes": [old]},
        headers=auth,
    )
    client.post(
        "/api/projects/src/checkpoint", json={"goal": "Ship v2", "done": ["migrate"]}, headers=auth
    )
    exported = client.get("/api/export", params={"project": "src"}, headers=auth).json()

    r = client.post("/api/import", params={"project": "dst"}, json=exported, headers=auth)
    assert r.status_code == 201, r.text
    assert r.json()["imported"] == 3 and r.json()["skipped_duplicates"] == 0

    copied = {
        m["content"]: m
        for m in client.get("/api/export", params={"project": "dst"}, headers=auth).json()[
            "memories"
        ]
    }
    mysql, pg = copied["DB is MySQL 8"], copied["DB is PostgreSQL 16"]
    assert mysql["status"] == "superseded" and mysql["superseded_by_id"] == pg["id"]
    assert pg["status"] == "verified"

    ctx = client.get("/api/projects/dst/context", headers=auth).json()["context"]
    assert "Goal: Ship v2" in ctx
    assert f"replaced by #{pg['id']}" in ctx

    # Importing the same file again changes nothing.
    again = client.post("/api/import", params={"project": "dst"}, json=exported, headers=auth)
    assert again.json()["imported"] == 0 and again.json()["skipped_duplicates"] == 3


@requires_db
def test_import_dedupes_within_one_file(client, auth):
    body = {
        "version": 1,
        "memories": [
            {"id": 1, "project": "p", "content": "same fact"},
            {"id": 2, "project": "p", "content": "same fact"},
            {
                "id": 3,
                "project": "p",
                "content": "old",
                "status": "superseded",
                "superseded_by_id": 2,
            },
        ],
    }
    r = client.post("/api/import", json=body, headers=auth).json()
    assert r["imported"] == 2 and r["skipped_duplicates"] == 1
    assert r["id_map"]["1"] == r["id_map"]["2"]
    old = client.get(f"/api/memories/{r['id_map']['3']}", headers=auth).json()
    assert old["superseded_by_id"] == r["id_map"]["1"]


@requires_db
def test_import_validation(client, auth):
    bad_version = client.post("/api/import", json={"version": 2, "memories": []}, headers=auth)
    assert bad_version.status_code == 422
    bad_kind = client.post(
        "/api/import",
        json={"memories": [{"project": "p", "content": "x", "kind": "bogus"}]},
        headers=auth,
    )
    assert bad_kind.status_code == 422
    assert client.post("/api/import", json={"memories": []}).status_code == 401


def _synced(content, name="db-choice", project="sync"):
    return {
        "project": project,
        "content": content,
        "source": "claude-code-memory",
        "meta": {"claude_code_name": name, "file": f"{name}.md"},
    }


@requires_db
def test_reimporting_an_edited_file_supersedes_the_old_memory(client, auth):
    client.post("/api/import", json={"memories": [_synced("DB is MySQL 8")]}, headers=auth)
    old = client.get("/api/memories", params={"project": "sync"}, headers=auth).json()["items"]
    assert len(old) == 1
    old_id = old[0]["id"]

    again = client.post(
        "/api/import",
        json={"memories": [_synced("DB is MySQL 8"), _synced("DB is PostgreSQL 16")]},
        headers=auth,
    ).json()
    assert again["imported"] == 1 and again["skipped_duplicates"] == 1
    assert again["superseded"] == 1

    replaced = client.get(f"/api/memories/{old_id}", headers=auth).json()
    assert replaced["status"] == "superseded"
    current = client.get(
        "/api/memories", params={"project": "sync", "status": "verified"}, headers=auth
    ).json()["items"]
    assert [m["content"] for m in current] == ["DB is PostgreSQL 16"]
    assert replaced["superseded_by_id"] == current[0]["id"]


@requires_db
def test_synced_memories_only_replace_the_same_file(client, auth):
    client.post(
        "/api/import",
        json={
            "memories": [
                _synced("Uses Redis", name="cache"),
                {"project": "sync", "content": "Hand-saved note", "source": "chatgpt"},
            ]
        },
        headers=auth,
    )
    r = client.post(
        "/api/import", json={"memories": [_synced("Uses Postgres", name="db")]}, headers=auth
    ).json()
    assert r["imported"] == 1 and r["superseded"] == 0
    current = client.get(
        "/api/memories", params={"project": "sync", "status": "verified"}, headers=auth
    ).json()["items"]
    assert len(current) == 3
