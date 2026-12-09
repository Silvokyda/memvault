"""Test configuration.

Database tests need Postgres with pgvector. Point MEMVAULT_TEST_DATABASE_URL at an empty
database (e.g. the `db` service from docker compose); otherwise they are skipped.
"""

import os

import pytest

TEST_DB = os.environ.get("MEMVAULT_TEST_DATABASE_URL")
TEST_TOKEN = "test-token"

# Configure before any memvault module reads settings.
if TEST_DB:
    os.environ["MEMVAULT_DATABASE_URL"] = TEST_DB
os.environ["MEMVAULT_API_TOKEN"] = TEST_TOKEN
os.environ["MEMVAULT_EMBEDDING_PROVIDER"] = "hash"
os.environ["MEMVAULT_EMBEDDING_DIM"] = "384"
os.environ.pop("MEMVAULT_ALLOW_NO_AUTH", None)
os.environ.pop("MEMVAULT_CONFLICT_THRESHOLD", None)

requires_db = pytest.mark.skipif(not TEST_DB, reason="MEMVAULT_TEST_DATABASE_URL not set")


@pytest.fixture(scope="session")
def migrated():
    if not TEST_DB:
        pytest.skip("MEMVAULT_TEST_DATABASE_URL not set")
    from alembic import command
    from alembic.config import Config

    root = os.path.dirname(os.path.dirname(__file__))
    cfg = Config(os.path.join(root, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(root, "migrations"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture()
def db(migrated):
    from sqlalchemy import text

    from memvault.db import get_engine, session_scope

    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE memories RESTART IDENTITY CASCADE"))
    with session_scope() as session:
        yield session


@pytest.fixture()
def client(migrated):
    from fastapi.testclient import TestClient
    from sqlalchemy import text

    from memvault.db import get_engine
    from memvault.main import create_app

    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE memories RESTART IDENTITY CASCADE"))
    with TestClient(create_app()) as c:
        yield c


@pytest.fixture()
def auth():
    return {"Authorization": f"Bearer {TEST_TOKEN}"}
