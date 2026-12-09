import pytest

from memvault import service
from memvault.models import MemoryStatus
from tests.conftest import requires_db

pytestmark = requires_db


def test_save_normalizes_project_and_tags(db):
    m, _ = service.save_memory(
        db, project="  My-App ", content="Uses FastAPI", tags=["API", " api"]
    )
    assert m.project == "my-app"
    assert m.tags == ["api"]
    assert m.status == MemoryStatus.VERIFIED


def test_supersede_hides_old_memory_from_search(db):
    old, _ = service.save_memory(db, project="lms", content="The backend database is MySQL 8")
    new, _ = service.save_memory(
        db, project="lms", content="The backend database is PostgreSQL 16", supersedes=[old.id]
    )
    db.refresh(old)
    assert old.status == MemoryStatus.SUPERSEDED
    assert old.superseded_by_id == new.id

    ids = [r.memory.id for r in service.search(db, project="lms", query="backend database")]
    assert new.id in ids and old.id not in ids

    with_history = service.search(
        db, project="lms", query="backend database", include_superseded=True
    )
    assert old.id in [r.memory.id for r in with_history]


def test_possible_conflicts_are_reported(db):
    first, _ = service.save_memory(db, project="lms", content="The backend database is MySQL 8")
    _, conflicts = service.save_memory(
        db, project="lms", content="The backend database is PostgreSQL 16"
    )
    assert first.id in [c.memory.id for c in conflicts]


def test_conflicts_ignore_other_projects(db):
    service.save_memory(db, project="a", content="The backend database is MySQL 8")
    _, conflicts = service.save_memory(db, project="b", content="The backend database is MySQL 8")
    assert conflicts == []


def test_cannot_supersede_across_projects(db):
    other, _ = service.save_memory(db, project="a", content="Something")
    with pytest.raises(ValueError):
        service.save_memory(db, project="b", content="Other thing", supersedes=[other.id])


def test_proposed_ranks_below_equal_verified(db):
    p, _ = service.save_memory(db, project="x", content="deploy on fly.io", status="proposed")
    v, _ = service.save_memory(db, project="x", content="deploy on fly.io", status="verified")
    results = service.search(db, project="x", query="deploy fly.io")
    assert [r.memory.id for r in results][:2] == [v.id, p.id]


def test_checkpoint_replaces_previous(db):
    first = service.checkpoint(db, project="lms", goal="Ship v2", next_steps=["load test"])
    second = service.checkpoint(db, project="lms", goal="Ship v2", next_steps=["deploy"])
    db.refresh(first)
    assert first.status == MemoryStatus.SUPERSEDED
    assert first.superseded_by_id == second.id
    assert second.meta["next_steps"] == ["deploy"]


def test_context_separates_current_proposed_and_history(db):
    old, _ = service.save_memory(db, project="lms", content="Database is MySQL")
    service.save_memory(db, project="lms", content="Database is PostgreSQL", supersedes=[old.id])
    service.save_memory(db, project="lms", content="Add Redis cache", status="proposed")
    service.checkpoint(db, project="lms", goal="Finish migration", next_steps=["Deploy"])

    ctx = service.compile_context(db, project="lms")
    current = ctx.index("## Current (verified)")
    proposed = ctx.index("## Proposed")
    history = ctx.index("## History")
    assert ctx.index("## Latest checkpoint") < current < proposed < history
    assert "Database is PostgreSQL" in ctx[current:proposed]
    assert "Add Redis cache" in ctx[proposed:history]
    assert "Database is MySQL" in ctx[history:]


def test_context_respects_token_budget(db):
    for i in range(200):
        service.save_memory(db, project="big", content=f"Fact number {i} " + "word " * 20)
    ctx = service.compile_context(db, project="big", token_budget=300)
    assert len(ctx) // 4 <= 330
    assert "truncated" in ctx


def test_empty_project_context(db):
    assert "No memories" in service.compile_context(db, project="nothing")


def test_set_status_superseded_requires_replacement(db):
    m, _ = service.save_memory(db, project="x", content="a")
    with pytest.raises(ValueError):
        service.set_status(db, m.id, "superseded")


def test_export(db):
    service.save_memory(db, project="a", content="one")
    service.save_memory(db, project="b", content="two")
    assert len(service.export(db)) == 2
    assert [m["content"] for m in service.export(db, "a")] == ["one"]
