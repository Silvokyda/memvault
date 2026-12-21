"""Request/response models for the REST API."""

from datetime import datetime
from typing import Generic, Literal, TypeVar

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


Item = TypeVar("Item")


class Page(BaseModel, Generic[Item]):
    items: list[Item]
    total: int
    page: int
    page_size: int


class MemoryCounts(BaseModel):
    memories: int
    proposed: int
    verified: int
    superseded: int


class CheckpointRef(BaseModel):
    id: int
    created_at: datetime


class ProjectSummary(MemoryCounts):
    project: str
    last_activity: datetime
    latest_checkpoint: CheckpointRef | None


class Overview(MemoryCounts):
    projects: int
    recent: list[MemoryOut]
    proposed_recent: list[MemoryOut]
    checkpoints: list[MemoryOut]
    project_activity: list[ProjectSummary]


class InstanceInfo(BaseModel):
    version: str
    authentication_required: bool
    embedding_provider: Literal["hash", "openai", "ollama"]
    embedding_dimensions: int
    context_token_budget: int
    proposed_weight: float
    conflict_threshold: float
    oauth_enabled: bool


class ImportMemory(BaseModel):
    """One memory as produced by GET /api/export. Unknown fields are ignored."""

    id: int | None = None
    project: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1)
    kind: MemoryKind = MemoryKind.FACT
    status: MemoryStatus = MemoryStatus.VERIFIED
    source: str | None = None
    tags: list[str] = []
    meta: dict = {}
    superseded_by_id: int | None = None
    created_at: str | None = None


class ImportRequest(BaseModel):
    version: Literal[1] = 1
    memories: list[ImportMemory]


class ImportResult(BaseModel):
    imported: int
    skipped_duplicates: int
    superseded: int = 0
    id_map: dict[str, int]


class DeleteResult(BaseModel):
    deleted: int
    previously_superseded: list[int]


class ProjectDeleteResult(BaseModel):
    project: str
    deleted: int
