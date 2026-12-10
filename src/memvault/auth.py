"""Bearer-token authentication shared by the REST API and the MCP endpoint."""

import hmac

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.types import ASGIApp, Receive, Scope, Send

from memvault.config import get_settings


def token_is_valid(authorization: str | None) -> bool:
    settings = get_settings()
    if settings.allow_no_auth:
        return True
    if not settings.api_token or not authorization:
        return False
    scheme, _, token = authorization.partition(" ")
    # Compare bytes: compare_digest raises TypeError on non-ASCII str input.
    return scheme.lower() == "bearer" and hmac.compare_digest(
        token.strip().encode(), settings.api_token.encode()
    )


_bearer = HTTPBearer(auto_error=False, description="The MEMVAULT_API_TOKEN value")


def require_token(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> None:
    """FastAPI dependency for REST routes. Also adds the Authorize button to /docs."""
    authorization = f"{credentials.scheme} {credentials.credentials}" if credentials else None
    if not token_is_valid(authorization):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        )


class BearerAuthMiddleware:
    """ASGI middleware protecting the mounted MCP app."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = dict(scope.get("headers") or [])
            auth = headers.get(b"authorization", b"").decode("latin-1") or None
            if not token_is_valid(auth):
                await send(
                    {
                        "type": "http.response.start",
                        "status": 401,
                        "headers": [
                            (b"content-type", b"application/json"),
                            (b"www-authenticate", b"Bearer"),
                        ],
                    }
                )
                await send(
                    {
                        "type": "http.response.body",
                        "body": b'{"detail":"Missing or invalid bearer token"}',
                    }
                )
                return
        await self.app(scope, receive, send)
