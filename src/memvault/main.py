"""ASGI application: REST API at /api, MCP (Streamable HTTP) at /mcp/, health at /health."""

import contextlib
import logging
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from mcp.server.transport_security import TransportSecuritySettings
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from memvault import __version__
from memvault.api import router
from memvault.auth import BearerAuthMiddleware
from memvault.config import get_settings
from memvault.db import get_engine
from memvault.mcp_server import mcp
from memvault.oauth import router as oauth_router
from memvault.web import RestProtection, mount_frontend

logger = logging.getLogger("memvault")


def create_app(frontend_dir: Path | None = None) -> FastAPI:
    settings = get_settings()
    if not settings.api_token and not settings.allow_no_auth:
        raise RuntimeError(
            "MEMVAULT_API_TOKEN is not set. Generate one (e.g. `openssl rand -hex 32`), "
            "or set MEMVAULT_ALLOW_NO_AUTH=true for local development only."
        )
    if settings.allow_no_auth:
        logger.warning("Authentication is DISABLED. Never expose this instance to a network.")
    elif len(settings.api_token) < 32:
        logger.warning(
            "MEMVAULT_API_TOKEN is shorter than 32 characters. "
            "Use a strong random token (e.g. `openssl rand -hex 32`)."
        )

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

    frontend = frontend_dir or Path("frontend/dist")
    # With the browser app built, /docs is its documentation site and Swagger UI moves aside.
    has_frontend = (frontend / "index.html").is_file()
    app = FastAPI(
        title="memvault",
        version=__version__,
        lifespan=lifespan,
        docs_url="/docs/swagger" if has_frontend else "/docs",
    )
    app.include_router(router)
    app.include_router(oauth_router)

    @app.exception_handler(httpx.HTTPError)
    async def embedding_provider_error(_: Request, exc: httpx.HTTPError):
        logger.error("Embedding provider request failed (%s)", type(exc).__name__)
        return JSONResponse(status_code=502, content={"detail": "Embedding provider unavailable"})

    @app.exception_handler(DBAPIError)
    async def database_error(_: Request, exc: DBAPIError):
        logger.error("Database operation failed (%s)", type(exc).__name__)
        return JSONResponse(status_code=503, content={"detail": "Database operation failed"})

    @app.get("/health", include_in_schema=False)
    def health():
        try:
            with get_engine().connect() as conn:
                conn.execute(text("SELECT 1"))
        except Exception:
            logger.warning("Health check: database unreachable")
            return JSONResponse(
                status_code=503,
                content={"status": "error", "database": "unreachable", "version": __version__},
            )
        return {"status": "ok", "version": __version__}

    app.mount("/mcp", BearerAuthMiddleware(mcp_app))
    mount_frontend(app, frontend)
    app.add_middleware(RestProtection)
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
