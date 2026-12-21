"""End-to-end MCP test: a real MCP client talking Streamable HTTP to the app."""

import asyncio

import httpx2
from mcp import ClientSession

from tests.conftest import TEST_TOKEN, requires_db

pytestmark = requires_db

EXPECTED_TOOLS = {
    "list_projects",
    "get_context",
    "save_memory",
    "search_memory",
    "checkpoint",
    "set_memory_status",
}


def _connect():
    from mcp.client.streamable_http import streamable_http_client

    from memvault.main import create_app

    app = create_app()
    http = httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=app),
        base_url="http://localhost",
        headers={"Authorization": f"Bearer {TEST_TOKEN}"},
    )
    return app, http, streamable_http_client


def test_mcp_tools_round_trip(migrated):
    from sqlalchemy import text

    from memvault.db import get_engine

    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE memories RESTART IDENTITY CASCADE"))

    async def run():
        app, http, streamable_http_client = _connect()
        async with app.router.lifespan_context(app), http:
            async with streamable_http_client("http://localhost/mcp/", http_client=http) as (
                read,
                write,
                *_,
            ):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools = {t.name for t in (await session.list_tools()).tools}
                    assert EXPECTED_TOOLS <= tools

                    await session.call_tool(
                        "save_memory",
                        {"project": "demo", "content": "Frontend is built with Next.js"},
                    )
                    await session.call_tool(
                        "checkpoint",
                        {
                            "project": "demo",
                            "goal": "Build landing page",
                            "next_steps": ["Add form"],
                        },
                    )
                    result = await session.call_tool("get_context", {"project": "demo"})
                    text_out = result.content[0].text
                    assert "Next.js" in text_out and "Add form" in text_out
                    assert "## Keep this memory current" in text_out

    asyncio.run(run())


def test_mcp_prompts(migrated):
    from sqlalchemy import text

    from memvault import service
    from memvault.db import get_engine, session_scope

    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE memories RESTART IDENTITY CASCADE"))
    with session_scope() as db:
        service.save_memory(db, project="demo", content="Payments go through Paystack")

    async def run():
        app, http, streamable_http_client = _connect()
        async with app.router.lifespan_context(app), http:
            async with streamable_http_client("http://localhost/mcp/", http_client=http) as (
                read,
                write,
                *_,
            ):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    prompts = {p.name: p for p in (await session.list_prompts()).prompts}
                    assert {"recall", "checkpoint"} <= set(prompts)
                    assert [a.name for a in prompts["checkpoint"].arguments] == ["project"]

                    recall = await session.get_prompt("recall", {"project": "demo"})
                    recall_text = recall.messages[0].content.text
                    assert "Paystack" in recall_text and "History (superseded)" in recall_text

                    cp = await session.get_prompt("checkpoint", {"project": "demo"})
                    assert "checkpoint tool" in cp.messages[0].content.text

    asyncio.run(run())
