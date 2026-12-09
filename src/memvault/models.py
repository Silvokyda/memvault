"""ORM models.

A memory is a single statement about a project (a fact, decision, preference, task,
checkpoint or note). Each memory carries a status so retrieval can tell what is current:

* proposed   - planned, suggested or unconfirmed
* verified   - confirmed and currently true
* superseded - replaced by a newer memory; kept as history, never served as current
"""

from datetime import datetime
from enum import StrEnum

from pgvector.sqlalchemy import Vector
from sqlalchemy import ARRAY, Computed, DateTime, ForeignKey, Index, Integer, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from memvault.config import get_settings


class MemoryKind(StrEnum):
    FACT = "fact"
    DECISION = "decision"
    PREFERENCE = "preference"
    TASK = "task"
    CHECKPOINT = "checkpoint"
    NOTE = "note"


class MemoryStatus(StrEnum):
    PROPOSED = "proposed"
    VERIFIED = "verified"
    SUPERSEDED = "superseded"


class Base(DeclarativeBase):
    pass


class Memory(Base):
    __tablename__ = "memories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    project: Mapped[str] = mapped_column(String(200), index=True)
    kind: Mapped[str] = mapped_column(String(20), default=MemoryKind.FACT)
    status: Mapped[str] = mapped_column(String(20), default=MemoryStatus.VERIFIED)
    content: Mapped[str] = mapped_column(Text)
    source: Mapped[str | None] = mapped_column(String(200), nullable=True)
    tags: Mapped[list[str]] = mapped_column(ARRAY(String(100)), default=list)
    meta: Mapped[dict] = mapped_column(JSONB, default=dict)
    superseded_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("memories.id", ondelete="SET NULL"), nullable=True
    )
    embedding = mapped_column(Vector(get_settings().embedding_dim))
    search_tsv = mapped_column(
        TSVECTOR, Computed("to_tsvector('english', content)", persisted=True)
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        Index("ix_memories_project_status", "project", "status"),
        Index("ix_memories_search_tsv", "search_tsv", postgresql_using="gin"),
    )

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "project": self.project,
            "kind": self.kind,
            "status": self.status,
            "content": self.content,
            "source": self.source,
            "tags": list(self.tags or []),
            "meta": dict(self.meta or {}),
            "superseded_by_id": self.superseded_by_id,
            "created_at": self.created_at.isoformat() if self.created_at else None,
            "updated_at": self.updated_at.isoformat() if self.updated_at else None,
        }
