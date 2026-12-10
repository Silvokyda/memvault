from pathlib import Path

from memvault.claude_code_import import collect, main, parse_memory_file, project_name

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
