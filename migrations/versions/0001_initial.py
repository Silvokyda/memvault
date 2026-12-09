"""Initial schema: memories table with status, full-text and vector search.

Revision ID: 0001
Revises:
Create Date: 2026-12-09
"""

from alembic import op

from memvault.config import get_settings

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    dim = int(get_settings().embedding_dim)
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.execute(
        f"""
        CREATE TABLE memories (
            id               SERIAL PRIMARY KEY,
            project          VARCHAR(200) NOT NULL,
            kind             VARCHAR(20)  NOT NULL DEFAULT 'fact'
                CHECK (kind IN ('fact','decision','preference','task','checkpoint','note')),
            status           VARCHAR(20)  NOT NULL DEFAULT 'verified'
                CHECK (status IN ('proposed','verified','superseded')),
            content          TEXT         NOT NULL,
            source           VARCHAR(200),
            tags             VARCHAR(100)[] NOT NULL DEFAULT '{{}}',
            meta             JSONB        NOT NULL DEFAULT '{{}}',
            superseded_by_id INTEGER REFERENCES memories(id) ON DELETE SET NULL,
            embedding        vector({dim}) NOT NULL,
            search_tsv       tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
            created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
            updated_at       TIMESTAMPTZ  NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_memories_project ON memories (project)")
    op.execute("CREATE INDEX ix_memories_project_status ON memories (project, status)")
    op.execute("CREATE INDEX ix_memories_search_tsv ON memories USING gin (search_tsv)")
    op.execute(
        "CREATE INDEX ix_memories_embedding ON memories USING hnsw (embedding vector_cosine_ops)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS memories")
