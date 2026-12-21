import json
from pathlib import Path

import httpx
import pytest

from memvault import claude_code_import
from memvault.claude_code_import import (
    collect,
    main,
    parse_memory_file,
    project_name,
    read_claude_config,
)

MEMORY = """---
name: deploy-branches
description: Staging deploys from develop, production from main
metadata:
  node_type: memory
  type: project
  modified: 2026-11-23T11:07:39.895Z
---

Production deploys only from main.
**Why:** staging broke twice.
"""


def _write(folder: Path, name: str, text: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_text(text, encoding="utf-8")


def test_parse_reads_nested_type_and_body():
    parsed = parse_memory_file(MEMORY)
    assert parsed["fields"]["name"] == "deploy-branches"
    assert parsed["fields"]["type"] == "project"
    assert parsed["fields"]["modified"].startswith("2026-11-23")
    assert parsed["body"].startswith("Production deploys")


def test_parse_without_frontmatter():
    assert parse_memory_file("just text") is None


def test_project_name_strips_home_and_container_folder():
    home = Path("C:/Users/me")
    assert project_name("C--Users-me-Desktop-Pigee", home) == "pigee"
    assert project_name("c--Users-me-Desktop-go-deliveries-api", home) == "go-deliveries-api"
    assert project_name("C--Users-me-myapp", home) == "myapp"
    assert project_name("D--work-thing", home) == "d--work-thing"


def test_collect_maps_files_and_skips_index(tmp_path):
    mem = tmp_path / "C--Users-me-Desktop-shop" / "memory"
    _write(mem, "MEMORY.md", "- [Deploy](deploy-branches.md) - index")
    _write(mem, "deploy-branches.md", MEMORY)
    _write(mem, "pref.md", "---\nname: tabs\ndescription: Prefers tabs\ntype: user\n---\n")
    _write(mem, "broken.md", "no frontmatter here")

    items, skipped = collect(tmp_path, project_override="shop")
    by_name = {i["meta"]["claude_code_name"]: i for i in items}

    assert set(by_name) == {"deploy-branches", "tabs"}
    deploy = by_name["deploy-branches"]
    assert deploy["project"] == "shop" and deploy["kind"] == "fact"
    assert deploy["content"].startswith("Staging deploys from develop")
    assert "Production deploys only from main." in deploy["content"]
    assert deploy["created_at"].startswith("2026-11-23")
    assert by_name["tabs"]["kind"] == "preference"
    assert by_name["tabs"]["content"] == "Prefers tabs"
    assert skipped == ["C--Users-me-Desktop-shop/broken.md: no frontmatter"]


def test_dry_run_sends_nothing(tmp_path, capsys):
    _write(tmp_path / "p" / "memory", "a.md", MEMORY)
    assert main(["--source", str(tmp_path), "--url", "http://127.0.0.1:9"]) == 0
    out = capsys.readouterr().out
    assert "1 memories in 1 projects" in out and "Dry run" in out


def _config(tmp_path: Path, servers: dict, *, in_project: bool = False) -> Path:
    data = (
        {"projects": {"C:/x": {"mcpServers": servers}}} if in_project else {"mcpServers": servers}
    )
    path = tmp_path / ".claude.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def test_read_claude_config_finds_url_and_token(tmp_path):
    path = _config(
        tmp_path,
        {
            "memvault": {
                "type": "http",
                "url": "https://memory.example.com/mcp/",
                "headers": {"Authorization": "Bearer secret-token"},
            }
        },
    )
    assert read_claude_config(path) == ("https://memory.example.com", "secret-token")


def test_read_claude_config_looks_in_projects(tmp_path):
    path = _config(tmp_path, {"memvault": {"url": "http://h:8000/mcp"}}, in_project=True)
    assert read_claude_config(path) == ("http://h:8000", None)


def test_read_claude_config_without_memvault(tmp_path):
    with pytest.raises(LookupError):
        read_claude_config(_config(tmp_path, {"other": {"url": "http://h/mcp"}}))


def test_if_changed_uploads_once_until_a_file_changes(tmp_path, monkeypatch):
    memory = tmp_path / "projects" / "p" / "memory"
    _write(memory, "a.md", MEMORY)
    config = _config(
        tmp_path,
        {"memvault": {"url": "http://h/mcp", "headers": {"Authorization": "Bearer t"}}},
    )
    calls = []

    def fake_post(url, json, headers, timeout):
        calls.append((url, headers["Authorization"], len(json["memories"])))
        return httpx.Response(
            201, json={"imported": 1, "skipped_duplicates": 0, "superseded": 0, "id_map": {}}
        )

    monkeypatch.setattr(claude_code_import.httpx, "post", fake_post)
    args = [
        "--source", str(tmp_path / "projects"),
        "--from-claude-config", str(config),
        "--state-file", str(tmp_path / "state.json"),
        "--apply", "--if-changed", "--quiet",
    ]  # fmt: skip
    assert main(args) == 0
    assert main(args) == 0
    assert calls == [("http://h/api/import", "Bearer t", 1)]

    _write(memory, "a.md", MEMORY.replace("only from main", "from main and hotfix"))
    assert main(args) == 0
    assert len(calls) == 2


def test_failed_upload_is_retried_next_time(tmp_path, monkeypatch):
    _write(tmp_path / "projects" / "p" / "memory", "a.md", MEMORY)
    responses = [
        httpx.Response(500, text="boom"),
        httpx.Response(201, json={"imported": 1, "skipped_duplicates": 0, "id_map": {}}),
    ]
    monkeypatch.setattr(claude_code_import.httpx, "post", lambda *a, **k: responses.pop(0))
    args = [
        "--source", str(tmp_path / "projects"), "--url", "http://h", "--token", "t",
        "--state-file", str(tmp_path / "state.json"), "--apply", "--if-changed",
    ]  # fmt: skip
    assert main(args) == 1
    assert main(args) == 0
    assert responses == []
