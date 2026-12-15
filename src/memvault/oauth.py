"""OAuth 2.1 authorization server for hosted MCP clients.

Hosted clients such as ChatGPT can only connect to remote MCP servers over OAuth; they
cannot send a static bearer token. This module implements the parts of the MCP
authorization spec those clients use:

* protected-resource and authorization-server metadata (RFC 9728, RFC 8414)
* dynamic client registration (RFC 7591), limited to allowed redirect hosts
* the authorization-code flow with PKCE (S256 only) and refresh-token rotation

MemVault is single-tenant, so the consent page asks for MEMVAULT_API_TOKEN: OAuth adds a
way for a client to hold a short-lived token, never a way in without the API token.
Codes and tokens are stored only as SHA-256 hashes, and every token is bound to a
fingerprint of the API token, so rotating MEMVAULT_API_TOKEN signs every client out.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import html
import ipaddress
import json
import secrets
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qsl, urlencode, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from memvault.config import get_settings
from memvault.db import get_db, session_scope
from memvault.models import OAuthClient, OAuthGrant

CODE_TTL = timedelta(minutes=10)
ACCESS_TTL = timedelta(hours=1)
REFRESH_TTL = timedelta(days=30)
MAX_CLIENTS = 200
MAX_REDIRECT_URIS = 5
MAX_FORM_BYTES = 16 * 1024
LOOPBACK = {"localhost", "127.0.0.1", "::1"}

router = APIRouter(include_in_schema=False)


# --------------------------------------------------------------------------- helpers


def enabled() -> bool:
    settings = get_settings()
    return settings.oauth_enabled and bool(settings.api_token) and not settings.allow_no_auth


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _fingerprint() -> str:
    return _hash("memvault-oauth:" + get_settings().api_token)


def _now() -> datetime:
    return datetime.now(UTC)


def base_url_from_scope(scope) -> str:
    settings = get_settings()
    if settings.public_url:
        return settings.public_url.rstrip("/")
    headers = dict(scope.get("headers") or [])
    host = headers.get(b"host", b"localhost").decode("latin-1")
    return f"{scope.get('scheme', 'http')}://{host}"


def issuer(request: Request) -> str:
    return base_url_from_scope(request.scope)


def resource_metadata_url(scope) -> str:
    return f"{base_url_from_scope(scope)}/.well-known/oauth-protected-resource/mcp"


def redirect_allowed(uri: str) -> bool:
    try:
        parts = urlsplit(uri)
        host = (parts.hostname or "").lower()
    except ValueError:
        return False
    if not host or parts.fragment or parts.username or parts.password:
        return False
    if host in LOOPBACK or _is_loopback_ip(host):
        return parts.scheme in {"http", "https"}
    if parts.scheme != "https":
        return False
    allowed = [h.lower().lstrip(".") for h in get_settings().oauth_redirect_hosts]
    return any(host == h or host.endswith("." + h) for h in allowed)


def _is_loopback_ip(host: str) -> bool:
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _pkce_matches(verifier: str, challenge: str) -> bool:
    digest = hashlib.sha256(verifier.encode()).digest()
    computed = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
    return hmac.compare_digest(computed.encode(), challenge.encode())


def _api_token_matches(candidate: str) -> bool:
    expected = get_settings().api_token.encode()
    return hmac.compare_digest(candidate.strip().encode("utf-8", "replace"), expected)


async def _form(request: Request) -> dict[str, str]:
    body = await request.body()
    if len(body) > MAX_FORM_BYTES:
        raise HTTPException(413, "Request body too large")
    return dict(parse_qsl(body.decode("utf-8", "replace"), keep_blank_values=True))


def _require_enabled() -> None:
    if not enabled():
        raise HTTPException(404, "Not Found")


def _token_error(error: str, description: str, status: int = 400) -> JSONResponse:
    return JSONResponse(
        {"error": error, "error_description": description},
        status_code=status,
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )


def _issue(db: Session, client_id: str, kind: str, ttl: timedelta, **fields) -> str:
    value = secrets.token_urlsafe(32)
    db.add(
        OAuthGrant(
            client_id=client_id,
            kind=kind,
            token_hash=_hash(value),
            key_fingerprint=_fingerprint(),
            expires_at=_now() + ttl,
            **fields,
        )
    )
    return value


def _token_pair(db: Session, client: OAuthClient, resource: str | None) -> JSONResponse:
    db.execute(
        delete(OAuthGrant).where(OAuthGrant.client_id == client.id, OAuthGrant.expires_at < _now())
    )
    access = _issue(db, client.id, "access", ACCESS_TTL, resource=resource)
    refresh = _issue(db, client.id, "refresh", REFRESH_TTL, resource=resource)
    client.last_used_at = _now()
    return JSONResponse(
        {
            "access_token": access,
            "token_type": "Bearer",
            "expires_in": int(ACCESS_TTL.total_seconds()),
            "refresh_token": refresh,
            "scope": "memvault",
        },
        headers={"Cache-Control": "no-store", "Pragma": "no-cache"},
    )


def access_token_is_valid(token: str) -> bool:
    """Check an OAuth access token presented to /mcp. Runs a database query."""
    if not enabled() or not token or len(token) > 200:
        return False
    with session_scope() as db:
        grant = db.scalar(
            select(OAuthGrant).where(
                OAuthGrant.token_hash == _hash(token), OAuthGrant.kind == "access"
            )
        )
        if grant is None or grant.expires_at <= _now():
            return False
        if not hmac.compare_digest(grant.key_fingerprint, _fingerprint()):
            return False
        client = db.get(OAuthClient, grant.client_id)
        if client is not None and (
            client.last_used_at is None or _now() - client.last_used_at > timedelta(minutes=5)
        ):
            client.last_used_at = _now()
        return True


# --------------------------------------------------------------------------- metadata


@router.get("/.well-known/oauth-protected-resource")
@router.get("/.well-known/oauth-protected-resource/mcp")
def protected_resource(request: Request):
    _require_enabled()
    base = issuer(request)
    return {
        "resource": f"{base}/mcp",
        "authorization_servers": [base],
        "bearer_methods_supported": ["header"],
        "scopes_supported": ["memvault"],
        "resource_name": "MemVault",
        "resource_documentation": f"{base}/docs/clients",
    }


@router.get("/.well-known/oauth-authorization-server")
@router.get("/.well-known/oauth-authorization-server/mcp")
@router.get("/.well-known/openid-configuration")
def authorization_server(request: Request):
    _require_enabled()
    base = issuer(request)
    return {
        "issuer": base,
        "authorization_endpoint": f"{base}/oauth/authorize",
        "token_endpoint": f"{base}/oauth/token",
        "registration_endpoint": f"{base}/oauth/register",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": ["memvault"],
        "service_documentation": f"{base}/docs/clients",
    }


# --------------------------------------------------------------------------- registration


@router.post("/oauth/register")
async def register(request: Request):
    _require_enabled()
    body = await request.body()
    if len(body) > MAX_FORM_BYTES:
        return _token_error("invalid_client_metadata", "Request body too large", 413)
    try:
        data = json.loads(body or b"null")
    except ValueError:
        return _token_error("invalid_client_metadata", "Body must be JSON")
    if not isinstance(data, dict):
        return _token_error("invalid_client_metadata", "Body must be a JSON object")
    uris = data.get("redirect_uris")
    if (
        not isinstance(uris, list)
        or not uris
        or len(uris) > MAX_REDIRECT_URIS
        or not all(isinstance(u, str) and len(u) <= 2000 for u in uris)
    ):
        return _token_error("invalid_redirect_uri", "Give one to five redirect_uris")
    rejected = [u for u in uris if not redirect_allowed(u)]
    if rejected:
        hosts = set()
        for uri in rejected:
            try:
                hosts.add(urlsplit(uri).hostname or uri)
            except ValueError:
                hosts.add(uri[:100])
        return _token_error(
            "invalid_redirect_uri",
            "Redirect host not allowed. Add it to MEMVAULT_OAUTH_REDIRECT_HOSTS: "
            + ", ".join(sorted(hosts)),
        )
    name = data.get("client_name")
    name = name.strip()[:100] if isinstance(name, str) and name.strip() else "MCP client"

    with session_scope() as db:
        # Unauthenticated registration must not grow the table without bound.
        db.execute(
            delete(OAuthClient).where(
                OAuthClient.last_used_at.is_(None),
                OAuthClient.created_at < _now() - timedelta(days=1),
            )
        )
        if (db.scalar(select(func.count()).select_from(OAuthClient)) or 0) >= MAX_CLIENTS:
            return _token_error("invalid_client_metadata", "Too many registered clients", 429)
        client = OAuthClient(id=secrets.token_urlsafe(24), name=name, redirect_uris=uris)
        db.add(client)
        client_id = client.id

    return JSONResponse(
        {
            "client_id": client_id,
            "client_id_issued_at": int(_now().timestamp()),
            "client_name": name,
            "redirect_uris": uris,
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "scope": "memvault",
        },
        status_code=201,
        headers={"Cache-Control": "no-store"},
    )


# --------------------------------------------------------------------------- authorize

AUTHORIZE_FIELDS = (
    "response_type",
    "client_id",
    "redirect_uri",
    "code_challenge",
    "code_challenge_method",
    "state",
    "scope",
    "resource",
)


def _redirect_with(uri: str, params: dict[str, str]) -> RedirectResponse:
    separator = "&" if urlsplit(uri).query else "?"
    return RedirectResponse(uri + separator + urlencode(params), status_code=303)


def _consent_headers(redirect_uri: str | None) -> dict[str, str]:
    form_targets = "'self'"
    if redirect_uri:
        parts = urlsplit(redirect_uri)
        form_targets += f" {parts.scheme}://{parts.netloc}"
    return {
        "Cache-Control": "no-store",
        "Content-Security-Policy": (
            "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; "
            f"frame-ancestors 'none'; form-action {form_targets}"
        ),
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
    }


def _page(title: str, body: str, redirect_uri: str | None = None, status: int = 200):
    document = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} - MemVault</title>
<style>
:root {{ color-scheme: light dark; --canvas:#f4f4f1; --surface:#fbfbf9; --ink:#18181b;
  --muted:#52525b; --line:#e2e2dd; --accent:#127a5d; --danger:#b42318; }}
@media (prefers-color-scheme: dark) {{ :root {{ --canvas:#09090b; --surface:#111113;
  --ink:#f4f4f5; --muted:#a1a1aa; --line:#27272a; --accent:#34b98c; --danger:#f97066; }} }}
* {{ box-sizing: border-box; }}
body {{ margin:0; min-height:100vh; display:grid; place-items:center; padding:24px;
  background:var(--canvas); color:var(--ink);
  font:14px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }}
main {{ width:100%; max-width:420px; background:var(--surface); border:1px solid var(--line);
  border-radius:8px; padding:28px; }}
.brand {{ font-weight:600; font-size:15px; margin:0 0 20px; color:var(--ink); }}
h1 {{ font-size:18px; line-height:1.3; margin:0 0 8px; }}
p {{ margin:0 0 12px; color:var(--muted); }}
dl {{ margin:16px 0; border-top:1px solid var(--line); }}
dl div {{ display:flex; justify-content:space-between; gap:16px; padding:8px 0;
  border-bottom:1px solid var(--line); }}
dt {{ color:var(--muted); }}
dd {{ margin:0; font-weight:500; text-align:right; overflow-wrap:anywhere; }}
label {{ display:block; font-weight:500; margin:16px 0 6px; }}
input[type=password] {{ width:100%; padding:9px 10px; border:1px solid var(--line);
  border-radius:6px; background:var(--canvas); color:var(--ink); font:inherit; }}
input:focus-visible, button:focus-visible {{ outline:2px solid var(--accent);
  outline-offset:2px; }}
.help {{ font-size:13px; margin:6px 0 0; }}
.error {{ color:var(--danger); margin:8px 0 0; }}
.actions {{ display:flex; gap:8px; margin-top:20px; }}
button {{ flex:1; padding:9px 12px; border-radius:6px; font:inherit; font-weight:500;
  cursor:pointer; border:1px solid var(--line); background:transparent; color:var(--ink); }}
button.primary {{ background:var(--accent); border-color:var(--accent); color:#fff; }}
@media (prefers-color-scheme: dark) {{ button.primary {{ color:#06140f; }} }}
.foot {{ font-size:13px; margin:16px 0 0; }}
</style></head>
<body><main><p class="brand">MemVault</p>{body}</main></body></html>"""
    return HTMLResponse(document, status_code=status, headers=_consent_headers(redirect_uri))


def _error_page(message: str, status: int = 400):
    return _page(
        "Cannot connect",
        f"<h1>This connection request is invalid</h1><p>{html.escape(message)}</p>"
        "<p>Start the connection again from your AI app.</p>",
        status=status,
    )


def _consent_page(client: OAuthClient, params: dict[str, str], error: str = ""):
    hidden = "".join(
        f'<input type="hidden" name="{name}" value="{html.escape(params.get(name, ""))}">'
        for name in AUTHORIZE_FIELDS
    )
    host = urlsplit(params["redirect_uri"]).hostname or ""
    message = f'<p class="error" role="alert">{html.escape(error)}</p>' if error else ""
    body = f"""<h1>Connect {html.escape(client.name)} to MemVault?</h1>
<p>It will be able to read, search and save memories in every project on this instance.</p>
<dl><div><dt>App</dt><dd>{html.escape(client.name)}</dd></div>
<div><dt>Returns to</dt><dd>{html.escape(host)}</dd></div></dl>
<form method="post" action="/oauth/authorize">{hidden}
<label for="api_token">API token</label>
<input id="api_token" name="api_token" type="password" autocomplete="current-password"
  required autofocus aria-describedby="token-help">
<p id="token-help" class="help">This instance's MEMVAULT_API_TOKEN. It is checked here and
never sent to the app.</p>{message}
<div class="actions">
<button type="submit" name="decision" value="deny" formnovalidate>Cancel</button>
<button class="primary" type="submit" name="decision" value="allow">Connect</button>
</div></form>
<p class="foot">You can disconnect it at any time in Settings.</p>"""
    return _page("Connect an app", body, redirect_uri=params["redirect_uri"])


def _validate_request(db: Session, params: dict[str, str]):
    """Return (client, None) or (None, error response). Errors before the redirect URI is
    trusted are shown on a page; later ones are sent back to the client."""
    client = db.get(OAuthClient, params.get("client_id", "")[:64])
    if client is None:
        return None, _error_page("Unknown client. The app must register again.")
    redirect_uri = params.get("redirect_uri", "")
    if redirect_uri not in client.redirect_uris or not redirect_allowed(redirect_uri):
        return None, _error_page("The redirect address does not match the registered app.")
    problem = None
    if params.get("response_type") != "code":
        problem = ("unsupported_response_type", "Only response_type=code is supported")
    elif params.get("code_challenge_method") != "S256" or not params.get("code_challenge"):
        problem = ("invalid_request", "PKCE with code_challenge_method=S256 is required")
    elif len(params.get("code_challenge", "")) > 128:
        problem = ("invalid_request", "code_challenge is too long")
    if problem:
        reply = {"error": problem[0], "error_description": problem[1]}
        if params.get("state"):
            reply["state"] = params["state"]
        return None, _redirect_with(redirect_uri, reply)
    return client, None


@router.get("/oauth/authorize")
def authorize_page(request: Request, db: Session = Depends(get_db)):
    _require_enabled()
    params = {k: v for k, v in request.query_params.items() if k in AUTHORIZE_FIELDS}
    client, problem = _validate_request(db, params)
    if problem is not None:
        return problem
    return _consent_page(client, params)


@router.post("/oauth/authorize")
async def authorize_submit(request: Request):
    _require_enabled()
    form = await _form(request)
    params = {k: v for k, v in form.items() if k in AUTHORIZE_FIELDS}
    code = None
    with session_scope() as db:
        client, problem = _validate_request(db, params)
        if problem is not None:
            return problem
        redirect_uri = params["redirect_uri"]
        state = {"state": params["state"]} if params.get("state") else {}
        if form.get("decision") != "allow":
            return _redirect_with(
                redirect_uri, {"error": "access_denied", "iss": issuer(request), **state}
            )
        if _api_token_matches(form.get("api_token", "")):
            code = _issue(
                db,
                client.id,
                "code",
                CODE_TTL,
                code_challenge=params["code_challenge"],
                redirect_uri=redirect_uri,
                resource=params.get("resource") or None,
            )
    if code is None:
        await asyncio.sleep(1)  # slow down guessing
        with session_scope() as db:
            client = db.get(OAuthClient, params["client_id"])
            return _consent_page(client, params, "That API token is not correct.")
    return _redirect_with(redirect_uri, {"code": code, "iss": issuer(request), **state})


# --------------------------------------------------------------------------- token


def _find_grant(db: Session, client_id: str, kind: str, value: str) -> OAuthGrant | None:
    return db.scalar(
        select(OAuthGrant).where(
            OAuthGrant.token_hash == _hash(value),
            OAuthGrant.kind == kind,
            OAuthGrant.client_id == client_id,
        )
    )


@router.post("/oauth/token")
async def token(request: Request):
    _require_enabled()
    form = await _form(request)
    grant_type = form.get("grant_type")
    with session_scope() as db:
        client = db.get(OAuthClient, form.get("client_id", "")[:64])
        if client is None:
            return _token_error("invalid_client", "Unknown client", 401)

        if grant_type == "authorization_code":
            grant = _find_grant(db, client.id, "code", form.get("code", ""))
            if grant is None:
                return _token_error("invalid_grant", "Unknown or used authorization code")
            db.delete(grant)  # single use, whatever happens next
            if grant.expires_at <= _now():
                return _token_error("invalid_grant", "Authorization code expired")
            if form.get("redirect_uri") and form["redirect_uri"] != grant.redirect_uri:
                return _token_error("invalid_grant", "redirect_uri does not match")
            verifier = form.get("code_verifier", "")
            if not (43 <= len(verifier) <= 128) or not _pkce_matches(
                verifier, grant.code_challenge or ""
            ):
                return _token_error("invalid_grant", "PKCE verification failed")
            if not hmac.compare_digest(grant.key_fingerprint, _fingerprint()):
                return _token_error("invalid_grant", "The API token changed; sign in again")
            return _token_pair(db, client, grant.resource)

        if grant_type == "refresh_token":
            grant = _find_grant(db, client.id, "refresh", form.get("refresh_token", ""))
            if grant is None:
                return _token_error("invalid_grant", "Unknown refresh token")
            db.delete(grant)  # rotate: each refresh token works once
            if grant.expires_at <= _now() or not hmac.compare_digest(
                grant.key_fingerprint, _fingerprint()
            ):
                return _token_error("invalid_grant", "Refresh token expired; sign in again")
            return _token_pair(db, client, grant.resource)

    return _token_error("unsupported_grant_type", "Use authorization_code or refresh_token")


# --------------------------------------------------------------------------- management


def list_clients(db: Session) -> list[dict]:
    active = (
        select(OAuthGrant.client_id, func.count().label("tokens"))
        .where(OAuthGrant.kind == "refresh", OAuthGrant.expires_at > _now())
        .group_by(OAuthGrant.client_id)
        .subquery()
    )
    rows = db.execute(
        select(OAuthClient, func.coalesce(active.c.tokens, 0))
        .outerjoin(active, active.c.client_id == OAuthClient.id)
        .where(OAuthClient.last_used_at.is_not(None))
        .order_by(OAuthClient.last_used_at.desc())
    ).all()
    return [
        {
            "id": client.id,
            "name": client.name,
            "redirect_hosts": sorted({urlsplit(u).hostname or "" for u in client.redirect_uris}),
            "created_at": client.created_at.isoformat(),
            "last_used_at": client.last_used_at.isoformat() if client.last_used_at else None,
            "connected": tokens > 0,
        }
        for client, tokens in rows
    ]


def revoke_client(db: Session, client_id: str) -> bool:
    client = db.get(OAuthClient, client_id)
    if client is None:
        return False
    db.delete(client)
    return True


def unauthorized_mcp_response(scope) -> Response:
    """401 for /mcp that tells OAuth clients where to find the authorization server."""
    challenge = "Bearer"
    if enabled():
        challenge = f'Bearer resource_metadata="{resource_metadata_url(scope)}"'
    return JSONResponse(
        {"detail": "Missing or invalid bearer token"},
        status_code=401,
        headers={"WWW-Authenticate": challenge},
    )
