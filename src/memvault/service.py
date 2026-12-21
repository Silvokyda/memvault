"""Core memory operations, shared by the REST API and the MCP server."""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from sqlalchemy import Text, cast, delete, func, select, true
from sqlalchemy.dialects.postgresql import TSQUERY
from sqlalchemy.orm import Session, defer

from memvault.config import get_settings
from memvault.embeddings import get_embedder
from memvault.models import Memory, MemoryKind, MemoryStatus

SearchMode = Literal["hybrid", "vector", "keyword"]
MemorySort = Literal["updated_desc", "updated_asc", "created_desc", "created_asc", "id_desc"]
RRF_K = 60

# Input limits. Keep column-backed limits in step with models.py.
MAX_CONTENT_CHARS = 20_000
MAX_PROJECT_CHARS = 200
MAX_SOURCE_CHARS = 200
MAX_TAGS = 50
MAX_TAG_CHARS = 100
MAX_META_CHARS = 20_000
MAX_QUERY_CHARS = 2_000
MAX_SUPERSEDES = 100
MAX_IMPORT_MEMORIES = 5_000
IMPORT_EMBED_BATCH = 100
# Meta field naming the file a memory was synced from (see claude_code_import). An edited
# file arrives with new content under the same name and replaces the memory it came from.
SYNC_NAME_FIELD = "claude_code_name"


class NotFoundError(LookupError):
    pass


@dataclass
class ScoredMemory:
    memory: Memory
    score: float

    def to_dict(self) -> dict:
        return {**self.memory.to_dict(), "score": round(self.score, 6)}


@dataclass(frozen=True)
class MemoryFilters:
    project: str | None = None
    status: MemoryStatus | None = None
    kind: MemoryKind | None = None
    tags: tuple[str, ...] = ()
    updated_from: datetime | None = None
    updated_before: datetime | None = None
    created_from: datetime | None = None
    created_before: datetime | None = None
    superseded_by: int | None = None

    def apply(self, stmt):
        if self.project is not None:
            stmt = stmt.where(Memory.project == _clean_project(self.project))
        if self.status is not None:
            stmt = stmt.where(Memory.status == self.status)
        if self.kind is not None:
            stmt = stmt.where(Memory.kind == self.kind)
        if self.tags:
            stmt = stmt.where(Memory.tags.contains([tag.strip().lower() for tag in self.tags]))
        if self.updated_from is not None:
            stmt = stmt.where(Memory.updated_at >= self.updated_from)
        if self.updated_before is not None:
            stmt = stmt.where(Memory.updated_at < self.updated_before)
        if self.created_from is not None:
            stmt = stmt.where(Memory.created_at >= self.created_from)
        if self.created_before is not None:
            stmt = stmt.where(Memory.created_at < self.created_before)
        if self.superseded_by is not None:
            stmt = stmt.where(Memory.superseded_by_id == self.superseded_by)
        return stmt


# --------------------------------------------------------------------------- writes


def save_memory(
    db: Session,
    *,
    project: str,
    content: str,
    kind: str = MemoryKind.FACT,
    status: str = MemoryStatus.VERIFIED,
    source: str | None = None,
    tags: Iterable[str] = (),
    meta: dict | None = None,
    supersedes: Iterable[int] = (),
) -> tuple[Memory, list[ScoredMemory]]:
    """Store a memory. Returns it with any existing memories that may conflict with it.

    `supersedes` lists ids of memories this one replaces; they are marked superseded.
    Possible conflicts are similar, still-current memories of the same kind in the same
    project. The caller (usually an LLM) decides whether to supersede them.
    """
    kind = MemoryKind(kind)
    status = MemoryStatus(status)
    if status is MemoryStatus.SUPERSEDED:
        raise ValueError("A new memory cannot be created as superseded")

    project = _clean_project(project)
    content, clean_tags, meta = _validate_fields(content, source, tags, meta)
    superseded_ids = set(supersedes)
    if len(superseded_ids) > MAX_SUPERSEDES:
        raise ValueError(f"a memory can supersede at most {MAX_SUPERSEDES} others")

    [embedding] = get_embedder().embed([content])
    memory = Memory(
        project=project,
        kind=kind,
        status=status,
        content=content,
        source=source,
        tags=clean_tags,
        meta=meta,
        embedding=embedding,
    )
    db.add(memory)
    db.flush()

    for old_id in superseded_ids:
        _mark_superseded(db, old_id, memory)

    conflicts = _possible_conflicts(db, memory, exclude=superseded_ids | {memory.id})
    db.refresh(memory)
    return memory, conflicts


def set_status(
    db: Session, memory_id: int, status: str, superseded_by: int | None = None
) -> Memory:
    memory = _get(db, memory_id)
    status = MemoryStatus(status)
    if status is MemoryStatus.SUPERSEDED:
        if superseded_by is None:
            raise ValueError("superseded_by is required when marking a memory superseded")
        _mark_superseded(db, memory_id, _get(db, superseded_by))
    else:
        memory.status = status
        memory.superseded_by_id = None
    db.flush()
    db.refresh(memory)
    return memory


def delete_memory(db: Session, memory_id: int) -> dict:
    """Permanently delete one memory.

    Memories it had superseded stay superseded (history) and lose their link; their ids
    are returned so the caller can restore one deliberately with set_status.
    """
    memory = _get(db, memory_id)
    replaced = list(
        db.scalars(
            select(Memory.id).where(Memory.superseded_by_id == memory_id).order_by(Memory.id)
        )
    )
    db.delete(memory)
    db.flush()
    return {"deleted": memory_id, "previously_superseded": replaced}


def delete_project(db: Session, project: str) -> int:
    """Permanently delete every memory in a project. Returns how many were deleted."""
    project = _clean_project(project)
    result = db.execute(delete(Memory).where(Memory.project == project))
    db.flush()
    return result.rowcount or 0


def checkpoint(
    db: Session,
    *,
    project: str,
    goal: str,
    done: Iterable[str] = (),
    next_steps: Iterable[str] = (),
    decisions: Iterable[str] = (),
    open_questions: Iterable[str] = (),
    files: Iterable[str] = (),
    source: str | None = None,
) -> Memory:
    """Record where work stands so another model or session can continue it.

    The new checkpoint supersedes the project's previous current checkpoint.
    """
    sections = {
        "done": list(done),
        "next_steps": list(next_steps),
        "decisions": list(decisions),
        "open_questions": list(open_questions),
        "files": list(files),
    }
    lines = [f"Goal: {goal.strip()}"]
    titles = {
        "done": "Done",
        "next_steps": "Next steps",
        "decisions": "Decisions",
        "open_questions": "Open questions",
        "files": "Files",
    }
    for key, items in sections.items():
        if items:
            lines.append(f"{titles[key]}:")
            lines.extend(f"- {item}" for item in items)

    project = _clean_project(project)
    # Serialize checkpoint handoffs for the same project across REST and MCP workers.
    db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(project, 7183))))
    previous = db.scalars(
        select(Memory.id).where(
            Memory.project == project,
            Memory.kind == MemoryKind.CHECKPOINT,
            Memory.status != MemoryStatus.SUPERSEDED,
        )
    ).all()
    memory, _ = save_memory(
        db,
        project=project,
        content="\n".join(lines),
        kind=MemoryKind.CHECKPOINT,
        status=MemoryStatus.VERIFIED,
        source=source,
        meta={"goal": goal.strip(), **sections},
        supersedes=previous,
    )
    return memory


def import_memories(db: Session, items: list[dict], *, project: str | None = None) -> dict:
    """Import memories in the format produced by `export`.

    Ids are reassigned; `superseded_by_id` links between imported memories are remapped
    to the new ids. Embeddings are recomputed with the current provider. A memory whose
    project, kind and content already exist is skipped, so re-running an import is safe.
    `project`, if given, overrides the project of every imported memory.

    A memory synced from a file (its meta names the file, see SYNC_NAME_FIELD) whose
    content changed supersedes the current memory from the same file and source, so an
    edited file does not leave two contradictory current memories.
    """
    if len(items) > MAX_IMPORT_MEMORIES:
        raise ValueError(f"at most {MAX_IMPORT_MEMORIES} memories per import")
    target = _clean_project(project) if project else None

    prepared = []
    seen_old_ids: set[int] = set()
    for n, item in enumerate(items):
        try:
            old_id = item.get("id")
            if old_id is not None:
                if old_id in seen_old_ids:
                    raise ValueError(f"duplicate id {old_id}")
                seen_old_ids.add(old_id)
            content, tags, meta = _validate_fields(
                item.get("content") or "",
                item.get("source"),
                item.get("tags") or (),
                item.get("meta"),
            )
            prepared.append(
                {
                    "old_id": old_id,
                    "project": target or _clean_project(item.get("project") or ""),
                    "kind": MemoryKind(item.get("kind") or MemoryKind.FACT),
                    "status": MemoryStatus(item.get("status") or MemoryStatus.VERIFIED),
                    "content": content,
                    "source": item.get("source"),
                    "tags": tags,
                    "meta": meta,
                    "superseded_by_old": item.get("superseded_by_id"),
                    "created_at": item.get("created_at"),
                }
            )
        except ValueError as exc:
            raise ValueError(f"memory #{n + 1}: {exc}") from exc

    # Existing memories, to skip duplicates and link to them.
    projects = {p["project"] for p in prepared}
    existing: dict[tuple[str, str, str], int] = {}
    if projects:
        rows = db.execute(
            select(Memory.project, Memory.kind, Memory.content, Memory.id).where(
                Memory.project.in_(projects)
            )
        ).all()
        existing = {(p, k, c): i for p, k, c, i in rows}

    id_map: dict[int, int] = {}
    new_rows: list[tuple[dict, Memory]] = []
    skipped = 0
    to_create = []
    first_in_import: dict[tuple[str, str, str], dict] = {}
    for p in prepared:
        key = (p["project"], str(p["kind"]), p["content"])
        p["aliases"] = []
        if key in existing:
            skipped += 1
            if p["old_id"] is not None:
                id_map[p["old_id"]] = existing[key]
        elif key in first_in_import:
            # Duplicate within this import: point its old id at the first copy.
            skipped += 1
            if p["old_id"] is not None:
                first_in_import[key]["aliases"].append(p["old_id"])
        else:
            first_in_import[key] = p
            to_create.append(p)

    embedder = get_embedder()
    for start in range(0, len(to_create), IMPORT_EMBED_BATCH):
        batch = to_create[start : start + IMPORT_EMBED_BATCH]
        vectors = embedder.embed([p["content"] for p in batch])
        for p, vec in zip(batch, vectors, strict=True):
            memory = Memory(
                project=p["project"],
                kind=p["kind"],
                status=p["status"],
                content=p["content"],
                source=p["source"],
                tags=p["tags"],
                meta=p["meta"],
                embedding=vec,
            )
            if p["created_at"]:
                try:
                    memory.created_at = datetime.fromisoformat(p["created_at"])
                except (TypeError, ValueError):
                    pass
            db.add(memory)
            new_rows.append((p, memory))
    db.flush()

    for p, memory in new_rows:
        for old_id in [p["old_id"], *p["aliases"]]:
            if old_id is not None:
                id_map[old_id] = memory.id
    for p, memory in new_rows:
        if p["superseded_by_old"] is not None:
            # Superseded memories whose replacement was not imported stay superseded
            # (history), just without a link.
            memory.superseded_by_id = id_map.get(p["superseded_by_old"])
    replaced = _supersede_synced(db, new_rows)
    db.flush()

    return {
        "imported": len(new_rows),
        "skipped_duplicates": skipped,
        "superseded": replaced,
        "id_map": {str(k): v for k, v in id_map.items()},
    }


# --------------------------------------------------------------------------- reads


def _read_memories():
    return select(Memory).options(defer(Memory.embedding), defer(Memory.search_tsv))


def _memory_rows(
    db: Session, filters: MemoryFilters, sort: MemorySort, limit: int, offset: int = 0
) -> list[dict]:
    order = {
        "updated_desc": Memory.updated_at.desc(),
        "updated_asc": Memory.updated_at.asc(),
        "created_desc": Memory.created_at.desc(),
        "created_asc": Memory.created_at.asc(),
        "id_desc": Memory.id.desc(),
    }[sort]
    items = db.scalars(
        filters.apply(_read_memories())
        .order_by(order, Memory.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return [memory.to_dict() for memory in items]


def browse_memories(
    db: Session, *, filters: MemoryFilters, page: int, page_size: int, sort: MemorySort
) -> dict:
    items = _memory_rows(db, filters, sort, page_size, (page - 1) * page_size)
    total = db.scalar(filters.apply(select(func.count()).select_from(Memory)))
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
    }


def _memory_counts():
    return (
        func.count().label("memories"),
        *(
            func.count().filter(Memory.status == status).label(status.value)
            for status in MemoryStatus
        ),
    )


def project_summaries(
    db: Session, *, page: int = 1, page_size: int = 25, project: str | None = None
) -> dict:
    counts = select(
        Memory.project, *_memory_counts(), func.max(Memory.updated_at).label("last_activity")
    ).group_by(Memory.project)
    total = select(func.count(func.distinct(Memory.project)))
    if project is not None:
        name = _clean_project(project)
        counts = counts.where(Memory.project == name)
        total = total.where(Memory.project == name)
    paged = (
        counts.order_by(func.max(Memory.updated_at).desc(), Memory.project)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .subquery()
    )
    latest = (
        select(Memory.id.label("checkpoint_id"), Memory.created_at.label("checkpoint_created"))
        .where(
            Memory.project == paged.c.project,
            Memory.kind == MemoryKind.CHECKPOINT,
            Memory.status == MemoryStatus.VERIFIED,
        )
        .order_by(Memory.created_at.desc(), Memory.id.desc())
        .limit(1)
        .lateral()
    )
    results = db.execute(
        select(paged, latest)
        .select_from(paged.outerjoin(latest, true()))
        .order_by(paged.c.last_activity.desc(), paged.c.project)
    ).mappings()
    items = []
    for row in results:
        item = dict(row)
        checkpoint_id = item.pop("checkpoint_id")
        checkpoint_created = item.pop("checkpoint_created")
        item["latest_checkpoint"] = (
            {"id": checkpoint_id, "created_at": checkpoint_created}
            if checkpoint_id is not None
            else None
        )
        items.append(item)
    return {
        "items": items,
        "total": db.scalar(total),
        "page": page,
        "page_size": page_size,
    }


def overview(db: Session) -> dict:
    counts = (
        db.execute(
            select(*_memory_counts(), func.count(func.distinct(Memory.project)).label("projects"))
        )
        .mappings()
        .one()
    )
    return {
        **counts,
        "recent": _memory_rows(db, MemoryFilters(), "updated_desc", 8),
        "proposed_recent": _memory_rows(
            db,
            MemoryFilters(status=MemoryStatus.PROPOSED),
            "updated_desc",
            4,
        ),
        "checkpoints": _memory_rows(
            db,
            MemoryFilters(kind=MemoryKind.CHECKPOINT, status=MemoryStatus.VERIFIED),
            "created_desc",
            4,
        ),
        "project_activity": project_summaries(db, page_size=4)["items"],
    }


def search(
    db: Session,
    *,
    project: str,
    query: str,
    limit: int = 10,
    mode: SearchMode = "hybrid",
    include_superseded: bool = False,
    status_aware: bool = True,
    kinds: Iterable[str] | None = None,
    filters: MemoryFilters | None = None,
) -> list[ScoredMemory]:
    """Hybrid search: full-text and vector rankings fused with reciprocal rank fusion.

    With status_aware=True (default) superseded memories are excluded unless requested,
    and proposed memories are down-weighted relative to verified ones.
    """
    project = _clean_project(project)
    if len(query) > MAX_QUERY_CHARS:
        raise ValueError(f"query must be at most {MAX_QUERY_CHARS} characters")
    limit = max(1, min(limit, 100))
    pool = max(limit * 4, 20)
    base = _read_memories().where(Memory.project == project)
    if filters is not None:
        base = filters.apply(base)
    if not include_superseded:
        base = base.where(Memory.status != MemoryStatus.SUPERSEDED)
    if kinds:
        base = base.where(Memory.kind.in_([MemoryKind(k) for k in kinds]))

    scores: dict[int, float] = {}
    by_id: dict[int, Memory] = {}

    if mode in ("hybrid", "vector"):
        [qvec] = get_embedder().embed([query])
        rows = db.scalars(base.order_by(Memory.embedding.cosine_distance(qvec)).limit(pool)).all()
        _fuse(rows, scores, by_id)

    if mode in ("hybrid", "keyword"):
        # OR the query terms so natural-language questions still match; ts_rank orders
        # documents that match more terms first.
        # plainto_tsquery already normalized the terms. Cast after joining them with OR
        # so English stemming is applied exactly once.
        tsq = cast(
            func.replace(cast(func.plainto_tsquery("english", query), Text), "&", "|"),
            TSQUERY,
        )
        rows = db.scalars(
            base.where(Memory.search_tsv.op("@@")(tsq))
            .order_by(func.ts_rank(Memory.search_tsv, tsq).desc())
            .limit(pool)
        ).all()
        _fuse(rows, scores, by_id)

    weight = get_settings().proposed_weight
    results = []
    for mid, score in scores.items():
        mem = by_id[mid]
        if status_aware:
            if mem.status == MemoryStatus.PROPOSED:
                score *= weight
            elif mem.status == MemoryStatus.SUPERSEDED:
                score *= 0.5
        results.append(ScoredMemory(mem, score))

    results.sort(key=lambda r: (r.score, r.memory.created_at), reverse=True)
    return results[:limit]


def compile_context(
    db: Session,
    *,
    project: str,
    query: str | None = None,
    token_budget: int | None = None,
    mode: SearchMode = "hybrid",
    include_history: bool = True,
) -> str:
    """Build a bounded, clearly labelled context block for a model to read.

    Sections, in priority order: latest checkpoint, current (verified) memories,
    proposed memories, and recently superseded memories marked as history.
    """
    project = _clean_project(project)
    budget = token_budget or get_settings().context_token_budget

    def recent(status: MemoryStatus, limit: int, exclude_kind: str | None = None) -> list[Memory]:
        stmt = select(Memory).where(Memory.project == project, Memory.status == status)
        if exclude_kind:
            stmt = stmt.where(Memory.kind != exclude_kind)
        return list(db.scalars(stmt.order_by(Memory.created_at.desc()).limit(limit)))

    latest_checkpoint = db.scalars(
        select(Memory)
        .where(
            Memory.project == project,
            Memory.kind == MemoryKind.CHECKPOINT,
            Memory.status == MemoryStatus.VERIFIED,
        )
        .order_by(Memory.created_at.desc())
        .limit(1)
    ).first()

    if query:
        hits = [r.memory for r in search(db, project=project, query=query, limit=30, mode=mode)]
        current = [m for m in hits if m.status == MemoryStatus.VERIFIED and m.kind != "checkpoint"]
        proposed = [m for m in hits if m.status == MemoryStatus.PROPOSED]
    else:
        current = recent(MemoryStatus.VERIFIED, 30, exclude_kind=MemoryKind.CHECKPOINT)
        proposed = recent(MemoryStatus.PROPOSED, 10)
    history = (
        recent(MemoryStatus.SUPERSEDED, 5, exclude_kind=MemoryKind.CHECKPOINT)
        if include_history
        else []
    )

    out: list[str] = [f"# Memory context for project '{project}'"]
    used = _tokens(out[0])

    def add_section(title: str, items: list[str]) -> None:
        nonlocal used
        if not items:
            return
        header = f"\n## {title}"
        if used + _tokens(header) > budget:
            return
        out.append(header)
        used += _tokens(header)
        for item in items:
            cost = _tokens(item)
            if used + cost > budget:
                out.append("- ... (truncated to fit token budget)")
                return
            out.append(item)
            used += cost

    if latest_checkpoint:
        add_section("Latest checkpoint (where work stands)", [latest_checkpoint.content])
    add_section("Current (verified)", [_line(m) for m in current])
    add_section("Proposed / not yet confirmed", [_line(m) for m in proposed])
    add_section(
        "History (superseded - do NOT treat as current)",
        [f"{_line(m)} -> replaced by #{m.superseded_by_id}" for m in history],
    )
    if len(out) == 1:
        out.append("\nNo memories stored for this project yet.")
    return "\n".join(out)


def get_memory(db: Session, memory_id: int) -> Memory:
    return _get(db, memory_id)


def list_projects(db: Session) -> list[dict]:
    rows = db.execute(
        select(Memory.project, func.count(), func.max(Memory.created_at))
        .group_by(Memory.project)
        .order_by(func.max(Memory.created_at).desc())
    ).all()
    return [
        {"project": p, "memories": n, "last_updated": ts.isoformat() if ts else None}
        for p, n, ts in rows
    ]


def last_saved(db: Session, project: str) -> datetime | None:
    """When the newest memory in a project was saved, or None if it has none."""
    return db.scalar(
        select(func.max(Memory.created_at)).where(Memory.project == _clean_project(project))
    )


def export(db: Session, project: str | None = None) -> list[dict]:
    stmt = select(Memory).order_by(Memory.id)
    if project:
        stmt = stmt.where(Memory.project == _clean_project(project))
    return [m.to_dict() for m in db.scalars(stmt)]


# --------------------------------------------------------------------------- helpers


def _validate_fields(
    content: str, source: str | None, tags: Iterable[str], meta: dict | None
) -> tuple[str, list[str], dict]:
    """Check size limits. Returns the cleaned content, tags and meta."""
    if not isinstance(content, str):
        raise ValueError("content must be a string")
    content = content.strip()
    if not content:
        raise ValueError("content must not be empty")
    if len(content) > MAX_CONTENT_CHARS:
        raise ValueError(f"content must be at most {MAX_CONTENT_CHARS} characters")
    if source is not None and len(source) > MAX_SOURCE_CHARS:
        raise ValueError(f"source must be at most {MAX_SOURCE_CHARS} characters")
    clean_tags = sorted({t.strip().lower() for t in tags if t.strip()})
    if len(clean_tags) > MAX_TAGS or any(len(t) > MAX_TAG_CHARS for t in clean_tags):
        raise ValueError(f"at most {MAX_TAGS} tags of up to {MAX_TAG_CHARS} characters each")
    meta = meta or {}
    if not isinstance(meta, dict):
        raise ValueError("meta must be an object")
    if len(json.dumps(meta, default=str)) > MAX_META_CHARS:
        raise ValueError(f"meta must serialize to at most {MAX_META_CHARS} characters")
    return content, clean_tags, meta


def _get(db: Session, memory_id: int) -> Memory:
    memory = db.get(Memory, memory_id)
    if memory is None:
        raise NotFoundError(f"memory {memory_id} not found")
    return memory


def _sync_key(project: str, source: str | None, meta: dict | None) -> tuple | None:
    name = (meta or {}).get(SYNC_NAME_FIELD)
    if not source or not isinstance(name, str) or not name:
        return None
    return (project, source, name)


def _supersede_synced(db: Session, new_rows: list[tuple[dict, Memory]]) -> int:
    """Mark current memories from the same synced file as replaced by the new import.

    Returns how many memories were superseded.
    """
    incoming: dict[tuple, Memory] = {}
    for _, memory in new_rows:
        key = _sync_key(memory.project, memory.source, memory.meta)
        if key and memory.status != MemoryStatus.SUPERSEDED:
            incoming[key] = memory
    if not incoming:
        return 0
    new_ids = {m.id for m in incoming.values()}
    candidates = db.scalars(
        select(Memory).where(
            Memory.project.in_({k[0] for k in incoming}),
            Memory.source.in_({k[1] for k in incoming}),
            Memory.status != MemoryStatus.SUPERSEDED,
            Memory.id.not_in(new_ids),
        )
    )
    count = 0
    for old in candidates:
        new = incoming.get(_sync_key(old.project, old.source, old.meta))
        if new is not None:
            old.status = MemoryStatus.SUPERSEDED
            old.superseded_by_id = new.id
            count += 1
    return count


def _mark_superseded(db: Session, old_id: int, new: Memory) -> None:
    old = _get(db, old_id)
    if old.id == new.id:
        raise ValueError("a memory cannot supersede itself")
    if old.project != new.project:
        raise ValueError("a memory can only supersede memories in the same project")
    old.status = MemoryStatus.SUPERSEDED
    old.superseded_by_id = new.id


def _possible_conflicts(db: Session, memory: Memory, exclude: set[int]) -> list[ScoredMemory]:
    threshold = get_settings().effective_conflict_threshold
    distance = Memory.embedding.cosine_distance(memory.embedding)
    rows = db.execute(
        select(Memory, distance)
        .where(
            Memory.project == memory.project,
            Memory.kind == memory.kind,
            Memory.status != MemoryStatus.SUPERSEDED,
            Memory.id.not_in(exclude),
            distance <= 1 - threshold,
        )
        .order_by(distance)
        .limit(5)
    ).all()
    return [ScoredMemory(m, 1 - float(d)) for m, d in rows]


def _fuse(rows: list[Memory], scores: dict[int, float], by_id: dict[int, Memory]) -> None:
    for rank, mem in enumerate(rows):
        by_id[mem.id] = mem
        scores[mem.id] = scores.get(mem.id, 0.0) + 1.0 / (RRF_K + rank + 1)


def _line(m: Memory) -> str:
    date = m.created_at.date().isoformat() if m.created_at else "?"
    return f"- [#{m.id} {m.kind}, {date}] {m.content}"


def _tokens(text: str) -> int:
    return max(1, len(text) // 4)


def _clean_project(project: str) -> str:
    project = project.strip().lower()
    if not project:
        raise ValueError("project must not be empty")
    if len(project) > MAX_PROJECT_CHARS:
        raise ValueError(f"project must be at most {MAX_PROJECT_CHARS} characters")
    return project
