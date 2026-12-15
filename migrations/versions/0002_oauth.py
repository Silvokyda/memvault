"""OAuth clients and grants for hosted MCP clients.

Revision ID: 0002
Revises: 0001
"""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE oauth_clients (
            id            VARCHAR(64)  PRIMARY KEY,
            name          VARCHAR(100) NOT NULL,
            redirect_uris TEXT[]       NOT NULL,
            created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
            last_used_at  TIMESTAMPTZ
        )
        """
    )
    op.execute(
        """
        CREATE TABLE oauth_grants (
            id              SERIAL PRIMARY KEY,
            client_id       VARCHAR(64) NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
            kind            VARCHAR(10) NOT NULL CHECK (kind IN ('code','access','refresh')),
            token_hash      VARCHAR(64) NOT NULL UNIQUE,
            code_challenge  VARCHAR(128),
            redirect_uri    TEXT,
            resource        TEXT,
            key_fingerprint VARCHAR(64) NOT NULL,
            expires_at      TIMESTAMPTZ NOT NULL,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_oauth_grants_client_id ON oauth_grants (client_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS oauth_grants")
    op.execute("DROP TABLE IF EXISTS oauth_clients")
