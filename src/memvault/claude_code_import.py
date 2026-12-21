"""Import Claude Code's file-based memories into memvault.

Claude Code keeps memories as Markdown files with YAML frontmatter under
~/.claude/projects/<encoded project path>/memory/. This reads them, maps each to a
memvault memory and sends them through POST /api/import, which skips duplicates, so
running it again is safe.

    memvault-import-claude-code              # dry run: show what would be imported
    memvault-import-claude-code --apply      # import

Run it on the machine where Claude Code is used; it talks to memvault over HTTP.

To sync automatically, run it from a Claude Code hook. --from-claude-config takes the server
URL and token from the memvault MCP server already set up in ~/.claude.json, and
--if-changed skips the upload when no memory file changed since the last successful sync:

    memvault-import-claude-code --apply --from-claude-config --if-changed --quiet
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

import httpx

# Claude Code memory type -> memvault kind.
KIND_BY_TYPE = {
    "project": "fact",
    "user": "preference",
    "feedback": "preference",
    "reference": "note",
}
INDEX_FILE = "MEMORY.md"
SOURCE = "claude-code-memory"
MAX_CONTENT_CHARS = 20_000
# Remembers what was last synced, so --if-changed can skip unchanged runs.
STATE_FILE = Path.home() / ".claude" / "memvault-sync.json"
# Folders commonly between the home directory and a project; dropped from project names.
CONTAINER_DIRS = {"desktop", "documents", "projects", "code", "src", "repos", "dev", "work"}


def parse_memory_file(text: str) -> dict | None:
    """Split a memory file into frontmatter fields and body. None if it has no frontmatter."""
    match = re.match(r"\A---\s*\n(.*?)\n---\s*\n?(.*)\Z", text, re.DOTALL)
    if not match:
        return None
    front, body = match.groups()
    fields: dict[str, str] = {}
    for line in front.splitlines():
        m = re.match(r"^\s*([A-Za-z_]+):\s*(.*?)\s*$", line)
        if m and m.group(2):
            # The first occurrence wins, so top-level keys beat nested ones of the same name.
            fields.setdefault(m.group(1), m.group(2).strip("\"'"))
    return {"fields": fields, "body": body.strip()}


def project_name(folder: str, home: Path | None = None) -> str:
    """Turn Claude Code's encoded folder name back into a short project name.

    'C--Users-me-Desktop-Pigee' -> 'pigee'. The encoding replaces path separators with
    dashes, so this strips the home prefix and common container folders.
    """
    home = home or Path.home()
    encoded_home = re.sub(r"[^A-Za-z0-9]", "-", str(home)).lower()
    name = folder.lower()
    if name.startswith(encoded_home):
        name = name[len(encoded_home) :]
    name = name.strip("-")
    first, _, rest = name.partition("-")
    if first in CONTAINER_DIRS and rest:
        name = rest
    return name or folder.lower()


def to_memory(path: Path, project: str) -> tuple[dict | None, str | None]:
    """Map one memory file to an import item. Returns (item, reason_skipped)."""
    parsed = parse_memory_file(path.read_text(encoding="utf-8", errors="replace"))
    if parsed is None:
        return None, "no frontmatter"
    fields, body = parsed["fields"], parsed["body"]
    name = fields.get("name") or path.stem
    description = fields.get("description", "")
    mem_type = fields.get("type", "").lower()

    parts = [p for p in (description, body) if p]
    if description and body.startswith(description):
        parts = [body]
    content = "\n\n".join(parts).strip()
    if not content:
        return None, "empty"
    if len(content) > MAX_CONTENT_CHARS:
        return None, f"longer than {MAX_CONTENT_CHARS} characters"

    created = fields.get("modified")
    if not created:
        created = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC).isoformat()

    tags = ["claude-code", mem_type or "untyped", name[:100]]
    return {
        "project": project,
        "kind": KIND_BY_TYPE.get(mem_type, "note"),
        "status": "verified",
        "content": content,
        "source": SOURCE,
        "tags": tags,
        "meta": {"claude_code_name": name, "claude_code_type": mem_type, "file": path.name},
        "created_at": created,
    }, None


def collect(root: Path, project_override: str | None = None) -> tuple[list[dict], list[str]]:
    """Find memory files under root. Accepts ~/.claude/projects or one memory folder."""
    if root.name == "memory":
        folders = [root]
    else:
        folders = sorted(p for p in root.glob("*/memory") if p.is_dir())

    items, skipped = [], []
    for folder in folders:
        project = project_override or project_name(folder.parent.name)
        for path in sorted(folder.glob("*.md")):
            if path.name == INDEX_FILE:
                continue
            item, reason = to_memory(path, project)
            if item:
                items.append(item)
            else:
                skipped.append(f"{folder.parent.name}/{path.name}: {reason}")
    return items, skipped


def _token(arg: str | None) -> str | None:
    if arg:
        return arg
    if os.environ.get("MEMVAULT_API_TOKEN"):
        return os.environ["MEMVAULT_API_TOKEN"]
    env = Path(".env")
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith("MEMVAULT_API_TOKEN="):
                return line.split("=", 1)[1].strip() or None
    return None


def read_claude_config(path: Path, server: str = "memvault") -> tuple[str, str | None]:
    """Find the memvault MCP server in Claude Code's config. Returns (base URL, token).

    Looks at the user-level mcpServers first, then at each project's. The base URL is the
    MCP URL without its trailing /mcp; the token comes from an "Authorization: Bearer"
    header, if the server has one.
    """
    data = json.loads(path.read_text(encoding="utf-8"))
    candidates = [data.get("mcpServers") or {}]
    candidates += [(p or {}).get("mcpServers") or {} for p in (data.get("projects") or {}).values()]
    for servers in candidates:
        entry = servers.get(server)
        if not entry or not entry.get("url"):
            continue
        url = re.sub(r"/mcp/?$", "", entry["url"].rstrip("/"))
        token = None
        for key, value in (entry.get("headers") or {}).items():
            if key.lower() == "authorization" and value.lower().startswith("bearer "):
                token = value[7:].strip() or None
        return url, token
    raise LookupError(f"no '{server}' MCP server with a url in {path}")


def fingerprint(url: str, items: list[dict]) -> str:
    body = json.dumps([url, items], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(body.encode("utf-8")).hexdigest()


def _last_synced(state_file: Path) -> str | None:
    try:
        return json.loads(state_file.read_text(encoding="utf-8")).get("fingerprint")
    except (OSError, ValueError):
        return None


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(
        description="Import Claude Code memory files into memvault (dry run by default)."
    )
    parser.add_argument(
        "--source",
        type=Path,
        default=Path.home() / ".claude" / "projects",
        help="~/.claude/projects (default) or a single .../memory folder",
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("MEMVAULT_URL", "http://localhost:8000"),
        help="memvault base URL (default: MEMVAULT_URL, or http://localhost:8000)",
    )
    parser.add_argument(
        "--token", help="API token (default: MEMVAULT_API_TOKEN, or .env in this folder)"
    )
    parser.add_argument(
        "--from-claude-config",
        nargs="?",
        const=Path.home() / ".claude.json",
        type=Path,
        metavar="PATH",
        help="take the URL and token from the memvault MCP server in ~/.claude.json",
    )
    parser.add_argument("--project", help="import everything into this one project")
    parser.add_argument("--apply", action="store_true", help="import (otherwise dry run)")
    parser.add_argument(
        "--if-changed",
        action="store_true",
        help="do nothing if no memory file changed since the last successful sync",
    )
    parser.add_argument("--state-file", type=Path, default=STATE_FILE, help=argparse.SUPPRESS)
    parser.add_argument("--quiet", action="store_true", help="print only changes and errors")
    args = parser.parse_args(argv)

    def say(text: str) -> None:
        if not args.quiet:
            print(text)

    if not args.source.exists():
        print(f"Not found: {args.source}", file=sys.stderr)
        return 1
    url, token = args.url, args.token
    if args.from_claude_config:
        try:
            url, config_token = read_claude_config(args.from_claude_config)
        except (OSError, ValueError, LookupError) as exc:
            print(f"Could not read Claude Code config: {exc}", file=sys.stderr)
            return 1
        token = token or config_token
    items, skipped = collect(args.source, args.project)

    by_project: dict[str, list[dict]] = {}
    for item in items:
        by_project.setdefault(item["project"], []).append(item)
    for project, project_items in sorted(by_project.items()):
        say(f"\n{project} ({len(project_items)})")
        for item in project_items:
            say(f"  {item['kind']:<10} {item['meta']['claude_code_name']}")
    for line in skipped:
        say(f"skipped: {line}")
    say(f"\n{len(items)} memories in {len(by_project)} projects, {len(skipped)} skipped.")

    if not args.apply:
        say("Dry run: nothing imported. Re-run with --apply to import.")
        return 0
    if not items:
        return 0
    current = fingerprint(url.rstrip("/"), items)
    if args.if_changed and _last_synced(args.state_file) == current:
        say("No memory file changed since the last sync.")
        return 0
    token = _token(token)
    if not token:
        print("No token: pass --token or set MEMVAULT_API_TOKEN.", file=sys.stderr)
        return 1
    try:
        resp = httpx.post(
            f"{url.rstrip('/')}/api/import",
            json={"version": 1, "memories": items},
            headers={"Authorization": f"Bearer {token}"},
            timeout=300,
        )
    except httpx.HTTPError as exc:
        print(f"Could not reach memvault at {url}: {exc}", file=sys.stderr)
        return 1
    if resp.status_code != 201:
        print(f"Import failed ({resp.status_code}): {resp.text}", file=sys.stderr)
        return 1
    result = resp.json()
    try:
        args.state_file.parent.mkdir(parents=True, exist_ok=True)
        args.state_file.write_text(
            json.dumps({"fingerprint": current, "synced_at": datetime.now(UTC).isoformat()}),
            encoding="utf-8",
        )
    except OSError as exc:
        print(f"Synced, but could not save sync state: {exc}", file=sys.stderr)
    changed = result["imported"] or result.get("superseded", 0)
    if changed or not args.quiet:
        print(
            f"memvault: imported {result['imported']}, skipped {result['skipped_duplicates']} "
            f"already present, replaced {result.get('superseded', 0)} older versions of "
            "edited files."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
