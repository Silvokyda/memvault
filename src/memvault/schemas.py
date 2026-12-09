"""Request/response models for the REST API."""

from pydantic import BaseModel, Field

from memvault.models import MemoryKind, MemoryStatus


class MemoryCreate(BaseModel):
    project: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)
    kind: MemoryKind = MemoryKind.FACT
    status: MemoryStatus = MemoryStatus.VERIFIED
    source: str | None = None
    tags: list[str] = []
    meta: dict = {}
    supersedes: list[int] = []


class StatusUpdate(BaseModel):
    status: MemoryStatus
    superseded_by: int | None = None


class CheckpointCreate(BaseModel):
    goal: str = Field(min_length=1)
    done: list[str] = []
    next_steps: list[str] = []
    decisions: list[str] = []
    open_questions: list[str] = []
    files: list[str] = []
    source: str | None = None


class MemoryOut(BaseModel):
    id: int
    project: str
    kind: str
    status: str
    content: str
    source: str | None
    tags: list[str]
    meta: dict
    superseded_by_id: int | None
    created_at: str | None
    updated_at: str | None
    score: float | None = None


class SaveResult(BaseModel):
    memory: MemoryOut
    possible_conflicts: list[MemoryOut]


class ContextOut(BaseModel):
    project: str
    context: str
