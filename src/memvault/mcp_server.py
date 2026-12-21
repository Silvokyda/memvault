"""MCP server exposing the memory tools.

Two ways to run it:
* Remote (recommended for a VPS): served over Streamable HTTP at /mcp/ by memvault.main.
* Local stdio: `memvault-mcp` (needs direct access to the database).
"""

from __future__ import annotations

from datetime import UTC, datetime

import anyio
from mcp.server.mcpserver import MCPServer

from memvault import __version__, service
from memvault.db import session_scope

INSTRUCTIONS = """\
memvault is the user's long-term memory, shared across AI tools and models.

Keep it in sync yourself. The user should never have to ask you to save: memvault only
knows what you send it, and nothing else records this conversation.

How to use it:
1. At the start of work on a project, call get_context(project) and read it before answering.
   If the user has not named a project, call list_projects and pick the one that matches
   what they are working on; ask if none clearly does. Reuse an existing project name
   rather than inventing a near-duplicate.
2. Save as you go, without being asked and without asking permission first. Whenever the
   conversation produces something durable, call save_memory in the same turn: a decision
   (with the reason), a new fact about the user or a project, a preference, a plan, a new
   project or product name, work completed, or an approach that failed and why.
   Do not save chit-chat, one-off questions, secrets, credentials or sensitive personal data.
3. Use status honestly: 'verified' for things that are confirmed true now, 'proposed'
   for plans or suggestions that have not happened yet.
4. When something changes, save the new memory and pass the ids it replaces in
   `supersedes`. If save_memory returns possible_conflicts, decide whether the new
   memory replaces them; if so, call set_memory_status(id, 'superseded', superseded_by=...).
5. After any substantial piece of work, and before the conversation ends, call checkpoint()
   with the goal, what was done, next steps, decisions and open questions, so another model
   can continue. Do this unprompted.
6. Never treat items under 'History (superseded)' as current.
"""

# Appended to get_context, so the reminder reaches clients that ignore server instructions.
SYNC_REMINDER = (
    "\n\n## Keep this memory current\n"
    "{freshness}"
    "Save durable facts, decisions, preferences, completed work and failed approaches from "
    "this conversation with save_memory as they come up, without waiting to be asked, and "
    "call checkpoint after substantial work. Skip chit-chat and secrets."
)
STALE_AFTER_DAYS = 3

mcp = MCPServer(name="memvault", version=__version__, instructions=INSTRUCTIONS)


async def _run(fn, *args, **kwargs):
    def call():
        with session_scope() as db:
            return fn(db, *args, **kwargs)

    return await anyio.to_thread.run_sync(call)


@mcp.tool()
async def list_projects() -> list[dict]:
    """List every project in memvault, most recently active first.

    Each entry has the project name, how many memories it holds and when it was last
    updated. Use it to find the right project name before calling get_context.
    """
    return await _run(service.list_projects)


@mcp.tool()
async def get_context(project: str, query: str | None = None, token_budget: int = 2000) -> str:
    """Get a compiled, token-bounded memory context for a project.

    Returns the latest checkpoint, current verified memories, proposed memories and recent
    superseded history. Pass `query` to focus on a topic. Call this before starting work.
    """

    def op(db):
        context = service.compile_context(
            db, project=project, query=query, token_budget=token_budget
        )
        return context + SYNC_REMINDER.format(freshness=_freshness(service.last_saved(db, project)))

    return await _run(op)


def _freshness(last: datetime | None, now: datetime | None = None) -> str:
    if last is None:
        return "Nothing is saved for this project yet.\n"
    days = ((now or datetime.now(UTC)) - last).days
    if days < STALE_AFTER_DAYS:
        return ""
    return (
        f"Last saved {days} days ago, so recent work is probably missing. If this "
        "conversation covers anything newer, save it now.\n"
    )


@mcp.tool()
async def save_memory(
    project: str,
    content: str,
    kind: str = "fact",
    status: str = "verified",
    tags: list[str] | None = None,
    supersedes: list[int] | None = None,
    source: str | None = None,
) -> dict:
    """Save one durable memory for a project.

    Call this proactively, in the same turn, whenever the conversation produces a
    decision, fact, preference, plan, completed work or failed approach worth keeping.
    Do not wait for the user to ask; memvault only knows what you save.

    kind: fact | decision | preference | task | note
    status: verified (confirmed true now) | proposed (planned or unconfirmed)
    supersedes: ids of memories this one replaces (they become history).
    source: the client or model saving it, e.g. "claude-desktop".
    Returns the saved memory and possible_conflicts: similar current memories that this
    one may contradict or duplicate.
    """

    def op(db):
        memory, conflicts = service.save_memory(
            db,
            project=project,
            content=content,
            kind=kind,
            status=status,
            tags=tags or [],
            supersedes=supersedes or [],
            source=source,
        )
        return {
            "memory": memory.to_dict(),
            "possible_conflicts": [c.to_dict() for c in conflicts],
        }

    return await _run(op)


@mcp.tool()
async def search_memory(
    project: str, query: str, limit: int = 10, include_superseded: bool = False
) -> list[dict]:
    """Search a project's memories by meaning and keywords (hybrid search).

    Superseded memories are excluded unless include_superseded is true.
    """

    def op(db):
        results = service.search(
            db, project=project, query=query, limit=limit, include_superseded=include_superseded
        )
        return [r.to_dict() for r in results]

    return await _run(op)


@mcp.tool()
async def checkpoint(
    project: str,
    goal: str,
    done: list[str] | None = None,
    next_steps: list[str] | None = None,
    decisions: list[str] | None = None,
    open_questions: list[str] | None = None,
    files: list[str] | None = None,
    source: str | None = None,
) -> dict:
    """Record where work on a project stands so another model or session can continue.

    Call this unprompted after any substantial piece of work and before a conversation ends.
    Replaces the project's previous checkpoint.
    """

    def op(db):
        return service.checkpoint(
            db,
            project=project,
            goal=goal,
            done=done or [],
            next_steps=next_steps or [],
            decisions=decisions or [],
            open_questions=open_questions or [],
            files=files or [],
            source=source,
        ).to_dict()

    return await _run(op)


@mcp.tool()
async def set_memory_status(memory_id: int, status: str, superseded_by: int | None = None) -> dict:
    """Change a memory's status: verified, proposed or superseded.

    Marking a memory superseded requires superseded_by (the id of the memory replacing it).
    """
    return await _run(lambda db: service.set_status(db, memory_id, status, superseded_by).to_dict())


# --------------------------------------------------------------------------- prompts
# MCP prompts show up as slash commands in clients, e.g. /mcp__memvault__recall in
# Claude Code.


@mcp.prompt(title="Recall project memory")
async def recall(project: str, topic: str = "") -> str:
    """Load a project's memory from memvault before starting work."""
    context = await _run(service.compile_context, project=project, query=topic or None)
    focus = f" Focus on: {topic}." if topic else ""
    return (
        f"Here is memvault's memory for project '{project}'.{focus}\n\n"
        f"{context}\n\n"
        "Treat 'Current (verified)' as true now and 'Proposed' as not yet confirmed. "
        "Never treat anything under 'History (superseded)' as current. "
        "Briefly summarize what you know about this project and where work stands, "
        "then ask what to work on. While we work, save new durable facts and decisions "
        "with save_memory, superseding memories they replace."
    )


# Named "checkpoint" for the slash command; the Python name avoids clashing with the tool.
@mcp.prompt(name="checkpoint", title="Save a checkpoint")
def checkpoint_prompt(project: str) -> str:
    """Save where work on a project stands, so another session or model can continue."""
    return (
        f"Save a memvault checkpoint for project '{project}' based on this conversation.\n\n"
        "1. Call the checkpoint tool with: goal, done, next_steps, decisions (with the "
        "reason), open_questions and files touched. Be specific; another model will "
        "continue from it without this conversation.\n"
        "2. Save any durable facts, decisions or preferences learned here with "
        "save_memory. If one replaces an existing memory, pass its id in `supersedes`.\n"
        "3. Do not save secrets, credentials or chit-chat.\n"
        "4. Finish with a short list of what you saved."
    )


def main_stdio() -> None:
    mcp.run("stdio")


if __name__ == "__main__":
    main_stdio()
