"""REST API routes (mounted under /api)."""

from dataclasses import replace
from datetime import UTC
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import AwareDatetime
from sqlalchemy.orm import Session

from memvault import __version__, oauth, service
from memvault.auth import require_token
from memvault.config import get_settings
from memvault.db import get_db
from memvault.models import MemoryKind, MemoryStatus
from memvault.schemas import (
    CheckpointCreate,
    ContextOut,
    DeleteResult,
    ImportRequest,
    ImportResult,
    InstanceInfo,
    MemoryCreate,
    MemoryOut,
    Overview,
    Page,
    ProjectDeleteResult,
    ProjectSummary,
    SaveResult,
    StatusUpdate,
)

router = APIRouter(prefix="/api", dependencies=[Depends(require_token)])


def _handle(exc: Exception) -> HTTPException:
    if isinstance(exc, service.NotFoundError):
        return HTTPException(status_code=404, detail=str(exc))
    return HTTPException(status_code=422, detail=str(exc))


def memory_filters(
    status: MemoryStatus | None = None,
    kind: MemoryKind | None = None,
    tag: Annotated[
        list[Annotated[str, Query(min_length=1, max_length=service.MAX_TAG_CHARS)]] | None,
        Query(max_length=service.MAX_TAGS),
    ] = None,
    updated_from: AwareDatetime | None = None,
    updated_before: AwareDatetime | None = None,
    created_from: AwareDatetime | None = None,
    created_before: AwareDatetime | None = None,
    superseded_by: int | None = Query(None, ge=1),
) -> service.MemoryFilters:
    if updated_from and updated_before and updated_from >= updated_before:
        raise HTTPException(422, "updated_before must be after updated_from")
    if created_from and created_before and created_from >= created_before:
        raise HTTPException(422, "created_before must be after created_from")
    if tag and any(not value.strip() for value in tag):
        raise HTTPException(422, "tags must contain a non-whitespace character")
    return service.MemoryFilters(
        status=status,
        kind=kind,
        tags=tuple(tag or ()),
        updated_from=updated_from.astimezone(UTC) if updated_from else None,
        updated_before=updated_before.astimezone(UTC) if updated_before else None,
        created_from=created_from.astimezone(UTC) if created_from else None,
        created_before=created_before.astimezone(UTC) if created_before else None,
        superseded_by=superseded_by,
    )


@router.get("/system", response_model=InstanceInfo)
def system_information():
    settings = get_settings()
    return {
        "version": __version__,
        "authentication_required": not settings.allow_no_auth,
        "embedding_provider": settings.embedding_provider,
        "embedding_dimensions": settings.embedding_dim,
        "context_token_budget": settings.context_token_budget,
        "proposed_weight": settings.proposed_weight,
        "conflict_threshold": settings.effective_conflict_threshold,
        "oauth_enabled": oauth.enabled(),
    }


@router.get("/oauth/clients")
def oauth_clients(db: Session = Depends(get_db)):
    """Apps connected through OAuth, such as ChatGPT."""
    return oauth.list_clients(db)


@router.delete("/oauth/clients/{client_id}", status_code=204)
def disconnect_oauth_client(client_id: str, db: Session = Depends(get_db)):
    """Disconnect an app: its tokens stop working immediately."""
    if not oauth.revoke_client(db, client_id):
        raise HTTPException(404, "Client not found")


@router.get("/overview", response_model=Overview)
def overview(db: Session = Depends(get_db)):
    return service.overview(db)


@router.get("/project-summaries", response_model=Page[ProjectSummary])
def project_summaries(
    project: str | None = Query(None, max_length=service.MAX_PROJECT_CHARS),
    page: int = Query(1, ge=1, le=1_000_000),
    page_size: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
):
    try:
        return service.project_summaries(db, page=page, page_size=page_size, project=project)
    except ValueError as exc:
        raise _handle(exc) from exc


@router.get("/memories", response_model=Page[MemoryOut])
def browse_memories(
    project: str | None = Query(None, max_length=service.MAX_PROJECT_CHARS),
    page: int = Query(1, ge=1, le=1_000_000),
    page_size: int = Query(25, ge=1, le=100),
    sort: service.MemorySort = "updated_desc",
    filters: service.MemoryFilters = Depends(memory_filters),
    db: Session = Depends(get_db),
):
    try:
        return service.browse_memories(
            db, filters=replace(filters, project=project), page=page, page_size=page_size, sort=sort
        )
    except ValueError as exc:
        raise _handle(exc) from exc


@router.post("/memories", response_model=SaveResult, status_code=201)
def create_memory(body: MemoryCreate, db: Session = Depends(get_db)):
    try:
        memory, conflicts = service.save_memory(db, **body.model_dump())
    except (ValueError, service.NotFoundError) as exc:
        raise _handle(exc) from exc
    return {"memory": memory.to_dict(), "possible_conflicts": [c.to_dict() for c in conflicts]}


@router.get("/memories/search", response_model=list[MemoryOut])
def search_memories(
    project: str = Query(max_length=service.MAX_PROJECT_CHARS),
    q: str = Query(min_length=1, max_length=service.MAX_QUERY_CHARS),
    limit: int = Query(10, ge=1, le=100),
    mode: Literal["hybrid", "vector", "keyword"] = "hybrid",
    include_superseded: bool = False,
    filters: service.MemoryFilters = Depends(memory_filters),
    db: Session = Depends(get_db),
):
    try:
        results = service.search(
            db,
            project=project,
            query=q,
            limit=limit,
            mode=mode,
            include_superseded=include_superseded,
            filters=filters,
        )
    except ValueError as exc:
        raise _handle(exc) from exc
    return [r.to_dict() for r in results]


@router.get("/memories/{memory_id}", response_model=MemoryOut)
def read_memory(memory_id: int, db: Session = Depends(get_db)):
    try:
        return service.get_memory(db, memory_id).to_dict()
    except service.NotFoundError as exc:
        raise _handle(exc) from exc


@router.patch("/memories/{memory_id}/status", response_model=MemoryOut)
def update_status(memory_id: int, body: StatusUpdate, db: Session = Depends(get_db)):
    try:
        return service.set_status(db, memory_id, body.status, body.superseded_by).to_dict()
    except (ValueError, service.NotFoundError) as exc:
        raise _handle(exc) from exc


@router.delete("/memories/{memory_id}", response_model=DeleteResult)
def delete_memory(memory_id: int, db: Session = Depends(get_db)):
    """Permanently delete a memory.

    To record that something stopped being true, supersede it instead: that keeps history.
    Memories this one had superseded stay superseded; their ids are returned so you can
    restore one with PATCH /memories/{id}/status.
    """
    try:
        return service.delete_memory(db, memory_id)
    except service.NotFoundError as exc:
        raise _handle(exc) from exc


@router.get("/projects")
def projects(db: Session = Depends(get_db)):
    return service.list_projects(db)


@router.delete("/projects/{project:path}", response_model=ProjectDeleteResult)
@router.delete("/project", response_model=ProjectDeleteResult)
def delete_project(
    project: str,
    confirm: str = Query(description="Repeat the project name to confirm"),
    db: Session = Depends(get_db),
):
    """Permanently delete every memory in a project. Export it first if unsure."""
    name = project.strip().lower()
    if confirm.strip().lower() != name:
        raise HTTPException(status_code=422, detail="confirm must equal the project name")
    try:
        deleted = service.delete_project(db, name)
    except ValueError as exc:
        raise _handle(exc) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail=f"project {name} has no memories")
    return {"project": name, "deleted": deleted}


@router.get("/projects/{project:path}/context", response_model=ContextOut)
@router.get("/project-context", response_model=ContextOut)
def context(
    project: str,
    q: str | None = Query(None, max_length=service.MAX_QUERY_CHARS),
    token_budget: int | None = Query(None, ge=100, le=32000),
    mode: service.SearchMode = "hybrid",
    include_history: bool = True,
    db: Session = Depends(get_db),
):
    try:
        text = service.compile_context(
            db,
            project=project,
            query=q,
            token_budget=token_budget,
            mode=mode,
            include_history=include_history,
        )
    except ValueError as exc:
        raise _handle(exc) from exc
    return {"project": project.strip().lower(), "context": text}


@router.post("/projects/{project:path}/checkpoint", response_model=MemoryOut, status_code=201)
@router.post("/project-checkpoints", response_model=MemoryOut, status_code=201)
def create_checkpoint(project: str, body: CheckpointCreate, db: Session = Depends(get_db)):
    try:
        return service.checkpoint(db, project=project, **body.model_dump()).to_dict()
    except ValueError as exc:
        raise _handle(exc) from exc


@router.get("/export")
def export(project: str | None = None, db: Session = Depends(get_db)):
    return {"version": 1, "memories": service.export(db, project)}


@router.post("/import", response_model=ImportResult, status_code=201)
def import_memories(
    body: ImportRequest,
    project: str | None = Query(None, max_length=200),
    db: Session = Depends(get_db),
):
    """Import the JSON produced by GET /api/export.

    Ids are reassigned and supersession links are kept. Memories that already exist
    (same project, kind and content) are skipped. Pass `project` to import everything
    into one project.
    """
    items = [m.model_dump(mode="json") for m in body.memories]
    try:
        return service.import_memories(db, items, project=project)
    except ValueError as exc:
        raise _handle(exc) from exc
