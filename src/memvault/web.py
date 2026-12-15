"""Serve the built browser application independently from the REST and MCP routes."""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from memvault.auth import token_is_valid

SPA_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": (
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; "
        "frame-ancestors 'none'; form-action 'self'; object-src 'none'"
    ),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}
BROWSER_ROUTES = {
    "memories",
    "projects",
    "checkpoints",
    "connections",
    "playground",
    "transfer",
    "health-status",
    "settings",
}


class BuildAssets(StaticFiles):
    async def get_response(self, path: str, scope: Scope):
        response = await super().get_response(path, scope)
        if response.status_code in {200, 304}:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            response.headers["X-Content-Type-Options"] = "nosniff"
        return response


def mount_frontend(app: FastAPI, directory: Path) -> None:
    index = directory / "index.html"
    if not index.is_file():
        return

    app.mount("/assets", BuildAssets(directory=directory / "assets"), name="web-assets")

    @app.get("/memvault.svg", include_in_schema=False)
    def icon():
        return FileResponse(directory / "memvault.svg", headers=SPA_HEADERS)

    @app.get("/licenses/inter.txt", include_in_schema=False)
    def font_license():
        return FileResponse(directory / "inter-OFL.txt", media_type="text/plain")

    def frontend():
        return FileResponse(index, headers=SPA_HEADERS)

    for path in ("/", *(f"/{route}" for route in sorted(BROWSER_ROUTES))):
        app.add_api_route(path, frontend, methods=["GET", "HEAD"], include_in_schema=False)

    # The public documentation site. Registered after FastAPI's own /docs/swagger and
    # /docs/oauth2-redirect routes, which therefore still take precedence.
    def documentation(path: str = ""):
        return FileResponse(index, headers=SPA_HEADERS)

    for path in ("/docs", "/docs/{path:path}"):
        app.add_api_route(path, documentation, methods=["GET", "HEAD"], include_in_schema=False)


class RestProtection:
    """Keep authenticated REST responses out of caches and bound JSON write bodies."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path = scope.get("path", "")
        if scope["type"] != "http" or not path.startswith("/api/"):
            await self.app(scope, receive, send)
            return

        async def send_private(message: Message):
            if message["type"] == "http.response.start":
                message["headers"] = [
                    *message.get("headers", []),
                    (b"cache-control", b"no-store"),
                    (b"x-content-type-options", b"nosniff"),
                ]
            await send(message)

        if scope["method"] not in {"POST", "PUT", "PATCH"}:
            await self.app(scope, receive, send_private)
            return

        headers = dict(scope.get("headers", []))
        if not token_is_valid(headers.get(b"authorization", b"").decode("latin-1")):
            await send_private(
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

        limit = (256 if path.rstrip("/") == "/api/import" else 8) * 1024 * 1024
        length = headers.get(b"content-length", b"")
        if length.isdigit() and int(length) > limit:
            await send_private(
                {
                    "type": "http.response.start",
                    "status": 413,
                    "headers": [(b"content-type", b"application/json")],
                }
            )
            await send(
                {"type": "http.response.body", "body": b'{"detail":"Request body too large"}'}
            )
            return

        size = 0

        async def receive_bounded():
            nonlocal size
            message = await receive()
            size += len(message.get("body", b""))
            if size > limit:
                raise HTTPException(413, "Request body too large")
            return message

        await self.app(scope, receive_bounded, send_private)
