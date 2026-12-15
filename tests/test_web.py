from fastapi.testclient import TestClient

from memvault.main import create_app


def test_static_application_is_isolated_from_operator_endpoints(tmp_path, auth):
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "app-deadbeef.js").write_text("console.log('fixture');")
    (tmp_path / "index.html").write_text("<html><title>MemVault fixture</title></html>")
    (tmp_path / "memvault.svg").write_text("<svg/>")

    with TestClient(create_app(tmp_path), base_url="http://localhost") as client:
        for path in (
            "/",
            "/memories",
            "/projects",
            "/checkpoints",
            "/connections",
            "/playground",
            "/transfer",
            "/health-status",
            "/settings",
        ):
            response = client.get(path, headers={"Accept": "text/html"})
            assert response.status_code == 200 and "MemVault fixture" in response.text
            assert response.headers["cache-control"] == "no-store"
            assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
        assert client.head("/").status_code == 200
        assert client.get("/memories").headers["content-type"].startswith("text/html")
        assert "immutable" in client.get("/assets/app-deadbeef.js").headers["cache-control"]
        assert client.get("/assets/missing.js").status_code == 404
        assert client.get("/api/missing", headers={"Accept": "text/html"}).status_code == 404
        assert client.get("/mcp").status_code == 401
        for path in ("/docs", "/docs/", "/docs/quickstart", "/docs/concepts/statuses"):
            response = client.get(path)
            assert response.status_code == 200 and "MemVault fixture" in response.text
            assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
        swagger = client.get("/docs/swagger")
        assert swagger.status_code == 200 and "swagger-ui" in swagger.text
        assert client.get("/docs/oauth2-redirect").status_code == 200
        assert "/api/memories" in client.get("/openapi.json").json()["paths"]
        assert client.get("/api/system").status_code == 401
        redirect = client.get("/api/system/", headers=auth, follow_redirects=False)
        assert redirect.status_code == 307 and redirect.headers["location"].endswith("/api/system")
        assert (
            client.get(
                "/api/system", headers={"Cookie": f"token={auth['Authorization']}"}
            ).status_code
            == 401
        )
        response = client.get("/api/system", headers=auth)
        assert response.headers["cache-control"] == "no-store"
        assert set(response.json()) == {
            "version",
            "authentication_required",
            "embedding_provider",
            "embedding_dimensions",
            "context_token_budget",
            "proposed_weight",
            "conflict_threshold",
            "oauth_enabled",
        }


def test_swagger_stays_at_docs_without_a_browser_build(tmp_path):
    with TestClient(create_app(tmp_path), base_url="http://localhost") as client:
        response = client.get("/docs")
        assert response.status_code == 200 and "swagger-ui" in response.text
        assert client.get("/docs/quickstart").status_code == 404


def test_rest_authentication_precedes_write_parsing_and_bounds_body(auth):
    with TestClient(create_app()) as client:
        response = client.post("/api/memories", content="{")
        assert response.status_code == 401
        response = client.post(
            "/api/memories", headers={**auth, "Content-Length": "8388609"}, content="{}"
        )
        assert response.status_code == 413
        assert response.headers["cache-control"] == "no-store"


def _save(client, auth, **kwargs):
    response = client.post("/api/memories", headers=auth, json=kwargs)
    assert response.status_code == 201
    return response.json()["memory"]


def test_memory_listing_filters_search_and_pagination(client, auth):
    one = _save(client, auth, project="infra/core", content="Database has backups", tags=["DB"])
    two = _save(
        client,
        auth,
        project="infra/core",
        content="Database accepts failover",
        kind="note",
        tags=["DB", "Failover"],
        status="proposed",
    )
    _save(
        client, auth, project="elsewhere", content="Database has backups", tags=["DB", "Failover"]
    )
    params = {"project": "infra/core", "page_size": 1, "sort": "created_asc", "tag": "db"}
    first = client.get("/api/memories", headers=auth, params=params).json()
    second = client.get("/api/memories", headers=auth, params={**params, "page": 2}).json()
    assert first["total"] == second["total"] == 2
    assert first["items"][0]["id"] == one["id"]
    assert second["items"][0]["id"] == two["id"]

    filters = [
        ("kind", "note"),
        ("status", "proposed"),
        ("tag", "DB"),
        ("tag", "failover"),
        ("updated_from", two["updated_at"]),
        ("project", "infra/core"),
    ]
    response = client.get("/api/memories", headers=auth, params=filters)
    assert [row["id"] for row in response.json()["items"]] == [two["id"]]
    search = client.get(
        "/api/memories/search",
        headers=auth,
        params=[*filters, ("q", "database"), ("mode", "keyword")],
    )
    assert [row["id"] for row in search.json()] == [two["id"]]
    assert search.json()[0]["score"] > 0
    by_creation = client.get(
        "/api/memories",
        headers=auth,
        params={"project": "infra/core", "created_before": two["created_at"]},
    ).json()
    assert [row["id"] for row in by_creation["items"]] == [one["id"]]
    assert client.get("/api/memories?page_size=101", headers=auth).status_code == 422
    assert client.get("/api/memories?updated_from=2026-01-01", headers=auth).status_code == 422


def test_overview_activity_checkpoints_and_context_options(client, auth):
    old = _save(client, auth, project="infra/core", content="The database region is Europe")
    new = _save(
        client,
        auth,
        project="infra/core",
        content="The database region is Africa",
        supersedes=[old["id"]],
    )
    _save(client, auth, project="another", content="Proposed later", status="proposed")
    for goal in ("Old handoff", "Current handoff"):
        checkpoint = client.post(
            "/api/project-checkpoints",
            headers=auth,
            params={"project": "infra/core"},
            json={"goal": goal},
        )
        assert checkpoint.status_code == 201
    summary = client.get("/api/overview", headers=auth).json()
    assert (
        summary["memories"],
        summary["projects"],
        summary["proposed"],
        summary["superseded"],
    ) == (5, 2, 1, 2)
    assert summary["checkpoints"][0]["meta"]["goal"] == "Current handoff"
    project = client.get(
        "/api/project-summaries", headers=auth, params={"project": "infra/core"}
    ).json()["items"][0]
    assert project["latest_checkpoint"]["id"] == checkpoint.json()["id"]
    assert project["last_activity"]
    history = client.get("/api/memories", headers=auth, params={"superseded_by": new["id"]}).json()
    assert [row["id"] for row in history["items"]] == [old["id"]]
    context = client.get(
        "/api/project-context",
        headers=auth,
        params={
            "project": "infra/core",
            "mode": "keyword",
            "q": "database",
            "include_history": "false",
        },
    )
    assert "Africa" in context.json()["context"] and "Europe" not in context.json()["context"]
    assert (
        client.delete(
            "/api/project", headers=auth, params={"project": "infra/core", "confirm": "wrong"}
        ).status_code
        == 422
    )
    deleted = client.delete(
        "/api/project", headers=auth, params={"project": "infra/core", "confirm": "infra/core"}
    )
    assert deleted.json()["deleted"] == 4
    assert client.get("/api/overview", headers=auth).json()["projects"] == 1
