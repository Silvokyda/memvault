"""OAuth for hosted MCP clients: discovery, registration, consent, tokens and revocation."""

import asyncio
import base64
import hashlib
import secrets
from urllib.parse import parse_qs, urlsplit

import pytest

from tests.conftest import TEST_TOKEN, requires_db

pytestmark = requires_db

REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect"
MCP_HEADERS = {"Accept": "application/json, text/event-stream"}
INITIALIZE = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": {"name": "test", "version": "1"},
    },
}


@pytest.fixture()
def http(migrated):
    from fastapi.testclient import TestClient
    from sqlalchemy import text

    from memvault.db import get_engine
    from memvault.main import create_app

    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE oauth_clients, memories RESTART IDENTITY CASCADE"))
    with TestClient(create_app(), base_url="http://localhost") as c:
        yield c


def _pkce():
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode()).digest()
    return verifier, base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def _register(http, redirect=REDIRECT):
    return http.post(
        "/oauth/register", json={"client_name": "ChatGPT", "redirect_uris": [redirect]}
    )


def _authorize_params(client_id, challenge, **extra):
    return {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": REDIRECT,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "state": "xyz",
        "resource": "http://localhost/mcp",
        **extra,
    }


def _approve(http, client_id, challenge, api_token=TEST_TOKEN):
    form = {**_authorize_params(client_id, challenge), "api_token": api_token, "decision": "allow"}
    return http.post("/oauth/authorize", data=form, follow_redirects=False)


def _sign_in(http):
    client_id = _register(http).json()["client_id"]
    verifier, challenge = _pkce()
    reply = _approve(http, client_id, challenge)
    code = parse_qs(urlsplit(reply.headers["location"]).query)["code"][0]
    tokens = http.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "client_id": client_id,
            "code": code,
            "redirect_uri": REDIRECT,
            "code_verifier": verifier,
        },
    ).json()
    return client_id, tokens


def _mcp(http, token):
    return http.post(
        "/mcp/", json=INITIALIZE, headers={**MCP_HEADERS, "Authorization": f"Bearer {token}"}
    )


def test_discovery_metadata(http):
    resource = http.get("/.well-known/oauth-protected-resource/mcp").json()
    assert resource["resource"] == "http://localhost/mcp"
    assert resource["authorization_servers"] == ["http://localhost"]

    server = http.get("/.well-known/oauth-authorization-server").json()
    assert server["issuer"] == "http://localhost"
    assert server["code_challenge_methods_supported"] == ["S256"]
    assert server["registration_endpoint"] == "http://localhost/oauth/register"


def test_mcp_challenge_points_at_metadata(http):
    reply = http.post("/mcp/", json=INITIALIZE, headers=MCP_HEADERS)
    assert reply.status_code == 401
    assert reply.headers["www-authenticate"] == (
        'Bearer resource_metadata="http://localhost/.well-known/oauth-protected-resource/mcp"'
    )


@pytest.mark.parametrize(
    "redirect",
    [
        "https://evil.example/callback",
        "http://chatgpt.com/callback",
        "https://chatgpt.com.evil.example/cb",
        "https://user@chatgpt.com/cb",
        "javascript:alert(1)",
    ],
)
def test_registration_rejects_untrusted_redirects(http, redirect):
    reply = _register(http, redirect)
    assert reply.status_code == 400
    assert reply.json()["error"] == "invalid_redirect_uri"


def test_registration_accepts_allowed_and_loopback_redirects(http):
    assert _register(http).status_code == 201
    assert _register(http, "http://127.0.0.1:33418/callback").status_code == 201


def test_full_flow(http):
    client_id = _register(http).json()["client_id"]
    verifier, challenge = _pkce()

    page = http.get("/oauth/authorize", params=_authorize_params(client_id, challenge))
    assert page.status_code == 200
    assert "Connect ChatGPT to MemVault?" in page.text
    assert "frame-ancestors 'none'" in page.headers["content-security-policy"]
    assert TEST_TOKEN not in page.text

    wrong = _approve(http, client_id, challenge, api_token="wrong-token")
    assert wrong.status_code == 200
    assert "That API token is not correct." in wrong.text

    reply = _approve(http, client_id, challenge)
    assert reply.status_code == 303
    location = urlsplit(reply.headers["location"])
    assert f"{location.scheme}://{location.netloc}{location.path}" == REDIRECT
    query = parse_qs(location.query)
    assert query["state"] == ["xyz"]
    assert query["iss"] == ["http://localhost"]

    exchange = {
        "grant_type": "authorization_code",
        "client_id": client_id,
        "code": query["code"][0],
        "redirect_uri": REDIRECT,
    }
    bad = http.post("/oauth/token", data={**exchange, "code_verifier": _pkce()[0]})
    assert bad.status_code == 400 and bad.json()["error"] == "invalid_grant"
    # A failed exchange burns the code, so a stolen code can't be retried.
    again = http.post("/oauth/token", data={**exchange, "code_verifier": verifier})
    assert again.status_code == 400

    _, tokens = _sign_in(http)
    assert tokens["token_type"] == "Bearer" and tokens["expires_in"] == 3600
    assert _mcp(http, tokens["access_token"]).status_code == 200
    assert _mcp(http, TEST_TOKEN).status_code == 200
    assert _mcp(http, "not-a-token").status_code == 401

    # OAuth tokens are for MCP only, not the REST API.
    rest = http.get("/api/projects", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert rest.status_code == 401


def test_refresh_rotates(http):
    client_id, tokens = _sign_in(http)
    refresh = {
        "grant_type": "refresh_token",
        "client_id": client_id,
        "refresh_token": tokens["refresh_token"],
    }
    fresh = http.post("/oauth/token", data=refresh)
    assert fresh.status_code == 200
    assert _mcp(http, fresh.json()["access_token"]).status_code == 200
    reused = http.post("/oauth/token", data=refresh)
    assert reused.status_code == 400 and reused.json()["error"] == "invalid_grant"


def test_deny_and_invalid_requests(http):
    client_id = _register(http).json()["client_id"]
    _, challenge = _pkce()
    form = {**_authorize_params(client_id, challenge), "decision": "deny"}
    denied = http.post("/oauth/authorize", data=form, follow_redirects=False)
    assert parse_qs(urlsplit(denied.headers["location"]).query)["error"] == ["access_denied"]

    no_pkce = http.get(
        "/oauth/authorize",
        params=_authorize_params(client_id, challenge, code_challenge_method="plain"),
        follow_redirects=False,
    )
    assert no_pkce.status_code == 303
    assert "error=invalid_request" in no_pkce.headers["location"]

    # Unknown clients and unregistered redirects get a page, never a redirect.
    unknown = http.get("/oauth/authorize", params=_authorize_params("nope", challenge))
    assert unknown.status_code == 400 and "location" not in unknown.headers
    other = http.get(
        "/oauth/authorize",
        params=_authorize_params(client_id, challenge, redirect_uri="https://chatgpt.com/other"),
    )
    assert other.status_code == 400 and "location" not in other.headers


def test_disconnect_and_token_rotation_revoke_access(http, auth):
    assert http.get("/api/system", headers=auth).json()["oauth_enabled"] is True
    client_id, tokens = _sign_in(http)
    listed = http.get("/api/oauth/clients", headers=auth).json()
    assert [c["name"] for c in listed] == ["ChatGPT"]
    assert listed[0]["connected"] is True and listed[0]["redirect_hosts"] == ["chatgpt.com"]

    assert http.delete(f"/api/oauth/clients/{client_id}", headers=auth).status_code == 204
    assert _mcp(http, tokens["access_token"]).status_code == 401
    assert http.get("/api/oauth/clients", headers=auth).json() == []

    _, tokens = _sign_in(http)
    from memvault.config import get_settings

    settings = get_settings()
    original = settings.api_token
    try:
        settings.api_token = "a-rotated-token-0123456789abcdef0123"
        assert _mcp(http, tokens["access_token"]).status_code == 401
    finally:
        settings.api_token = original
    assert _mcp(http, tokens["access_token"]).status_code == 200


def test_list_projects_tool(http, auth):
    created = http.post(
        "/api/memories", json={"project": "alpha", "content": "Alpha uses Postgres"}, headers=auth
    )
    assert created.status_code == 201

    from mcp import ClientSession

    from tests.test_mcp import _connect

    async def run():
        app, client, streamable_http_client = _connect()
        async with app.router.lifespan_context(app), client:
            async with streamable_http_client("http://localhost/mcp/", http_client=client) as (
                read,
                write,
                *_,
            ):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    return await session.call_tool("list_projects", {})

    result = asyncio.run(run())
    assert not result.is_error
    projects = result.structured_content["result"]
    assert [p["project"] for p in projects] == ["alpha"]
    assert projects[0]["memories"] == 1
