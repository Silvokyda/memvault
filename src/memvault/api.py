"""REST API routes (mounted under /api)."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from memvault import service
from memvault.auth import require_token
from memvault.db import get_db
from memvault.schemas import (
    CheckpointCreate,
    ContextOut,
    DeleteResult,
    ImportRequest,
    ImportResult,
    MemoryCreate,
    MemoryOut,
    ProjectDeleteResult,
    SaveResult,
    StatusUpdate,
)

router = APIRouter(prefix="/api", dependencies=[Depends(require_token)])


def _handle(exc: Exception) -> HTTPException:
    if isinstance(exc, service.NotFoundError):
        return HTTPException(status_code=404, detail=str(exc))
    return HTTPException(status_code=422, detail=str(exc))


@router.post("/memories", response_model=SaveResult, status_code=201)
def create_memory(body: MemoryCreate, db: Session = Depends(get_db)):
    try:
        memory, conflicts = service.save_memory(db, **body.model_dump())
    except (ValueError, service.NotFoundError) as exc:
        raise _handle(exc) from exc
    return {"memory": memory.to_dict(), "possible_conflicts": [c.to_dict() for c in conflicts]}


@router.get("/memories/search", response_model=list[MemoryOut])
def search_memories(
    project: str,
    q: str = Query(min_length=1, max_length=service.MAX_QUERY_CHARS),
    limit: int = Query(10, ge=1, le=100),
    mode: Literal["hybrid", "vector", "keyword"] = "hybrid",
    include_superseded: bool = False,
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


@router.delete("/projects/{project}", response_model=ProjectDeleteResult)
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


@router.get("/projects/{project}/context", response_model=ContextOut)
def context(
    project: str,
    q: str | None = Query(None, max_length=service.MAX_QUERY_CHARS),
    token_budget: int | None = Query(None, ge=100, le=32000),
    db: Session = Depends(get_db),
):
    try:
        text = service.compile_context(db, project=project, query=q, token_budget=token_budget)
    except ValueError as exc:
        raise _handle(exc) from exc
    return {"project": project.strip().lower(), "context": text}


@router.post("/projects/{project}/checkpoint", response_model=MemoryOut, status_code=201)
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
