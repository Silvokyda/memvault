from tests.conftest import requires_db

pytestmark = requires_db


def _save(client, auth, project, content, supersedes=()):
    r = client.post(
        "/api/memories",
        json={"project": project, "content": content, "supersedes": list(supersedes)},
        headers=auth,
    )
    assert r.status_code == 201, r.text
    return r.json()["memory"]["id"]


def test_delete_memory(client, auth):
    mid = _save(client, auth, "p", "temporary note")
    r = client.delete(f"/api/memories/{mid}", headers=auth)
    assert r.status_code == 200
    assert r.json() == {"deleted": mid, "previously_superseded": []}
    assert client.get(f"/api/memories/{mid}", headers=auth).status_code == 404
    assert client.delete(f"/api/memories/{mid}", headers=auth).status_code == 404


def test_deleting_replacement_keeps_old_memory_as_history(client, auth):
    old = _save(client, auth, "p", "DB is MySQL 8")
    new = _save(client, auth, "p", "DB is PostgreSQL 16", supersedes=[old])

    r = client.delete(f"/api/memories/{new}", headers=auth).json()
    assert r["previously_superseded"] == [old]

    kept = client.get(f"/api/memories/{old}", headers=auth).json()
    assert kept["status"] == "superseded" and kept["superseded_by_id"] is None

    # It can be restored deliberately.
    r = client.patch(f"/api/memories/{old}/status", json={"status": "verified"}, headers=auth)
    assert r.json()["status"] == "verified"


def test_delete_project_requires_confirmation(client, auth):
    _save(client, auth, "scratch", "one")
    _save(client, auth, "scratch", "two")
    keep = _save(client, auth, "keep", "stays")

    assert client.delete("/api/projects/scratch", headers=auth).status_code == 422
    assert (
        client.delete(
            "/api/projects/scratch", params={"confirm": "other"}, headers=auth
        ).status_code
        == 422
    )

    r = client.delete("/api/projects/Scratch", params={"confirm": "scratch"}, headers=auth)
    assert r.status_code == 200 and r.json() == {"project": "scratch", "deleted": 2}

    projects = {p["project"] for p in client.get("/api/projects", headers=auth).json()}
    assert projects == {"keep"}
    assert client.get(f"/api/memories/{keep}", headers=auth).status_code == 200

    missing = client.delete("/api/projects/scratch", params={"confirm": "scratch"}, headers=auth)
    assert missing.status_code == 404


def test_delete_requires_token(client):
    assert client.delete("/api/memories/1").status_code == 401
    assert client.delete("/api/projects/x", params={"confirm": "x"}).status_code == 401
