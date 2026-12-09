"""ASGI application: REST API at /api, MCP (Streamable HTTP) at /mcp/, health at /health."""

import contextlib
import logging

from fastapi import FastAPI
from mcp.server.transport_security import TransportSecuritySettings

from memvault import __version__
from memvault.api import router
from memvault.auth import BearerAuthMiddleware
from memvault.config import get_settings
from memvault.mcp_server import mcp

logger = logging.getLogger("memvault")


def create_app() -> FastAPI:
    settings = get_settings()
    if not settings.api_token and not settings.allow_no_auth:
        raise RuntimeError(
            "MEMVAULT_API_TOKEN is not set. Generate one (e.g. `openssl rand -hex 32`), "
            "or set MEMVAULT_ALLOW_NO_AUTH=true for local development only."
        )
    if settings.allow_no_auth:
        logger.warning("Authentication is DISABLED. Never expose this instance to a network.")

    security = TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=settings.allowed_hosts,
        allowed_origins=[f"https://{h}" for h in settings.allowed_hosts]
        + [f"http://{h}" for h in settings.allowed_hosts],
    )
    mcp_app = mcp.streamable_http_app(streamable_http_path="/", transport_security=security)

    @contextlib.asynccontextmanager
    async def lifespan(_: FastAPI):
        async with mcp.session_manager.run():
            yield

    app = FastAPI(title="memvault", version=__version__, lifespan=lifespan)
    app.include_router(router)

    @app.get("/health", include_in_schema=False)
    def health():
        return {"status": "ok", "version": __version__}

    app.mount("/mcp", BearerAuthMiddleware(mcp_app))
    app.add_middleware(_McpSlashMiddleware)
    return app


class _McpSlashMiddleware:
    """Serve /mcp and /mcp/ identically (some clients don't follow POST redirects)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path") == "/mcp":
            scope = {**scope, "path": "/mcp/", "raw_path": b"/mcp/"}
        await self.app(scope, receive, send)


app = create_app()
