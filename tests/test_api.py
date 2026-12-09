from tests.conftest import requires_db

pytestmark = requires_db


def test_health_is_public(client):
    assert client.get("/health").json()["status"] == "ok"


def test_api_requires_token(client):
    assert client.get("/api/projects").status_code == 401
    assert client.get("/api/projects", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_mcp_requires_token(client):
    resp = client.post("/mcp/", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
    assert resp.status_code == 401


def test_create_search_context_flow(client, auth):
    r = client.post(
        "/api/memories",
        json={"project": "lms", "content": "The backend database is MySQL 8"},
        headers=auth,
    )
    assert r.status_code == 201
    old_id = r.json()["memory"]["id"]

    r = client.post(
        "/api/memories",
        json={
            "project": "lms",
            "content": "The backend database is PostgreSQL 16",
            "supersedes": [old_id],
        },
        headers=auth,
    )
    assert r.status_code == 201

    hits = client.get(
        "/api/memories/search", params={"project": "lms", "q": "database"}, headers=auth
    ).json()
    assert [h["content"] for h in hits] == ["The backend database is PostgreSQL 16"]

    ctx = client.get("/api/projects/lms/context", headers=auth).json()["context"]
    assert "History (superseded" in ctx

    exported = client.get("/api/export", headers=auth).json()
    assert exported["version"] == 1 and len(exported["memories"]) == 2


def test_validation_errors(client, auth):
    r = client.post(
        "/api/memories", json={"project": "x", "content": "a", "kind": "bogus"}, headers=auth
    )
    assert r.status_code == 422
    r = client.patch("/api/memories/999/status", json={"status": "verified"}, headers=auth)
    assert r.status_code == 404
