"""Stale-fact retrieval benchmark.

For each scenario a sequence of memories is written (later ones superseding earlier ones),
then a question is asked. We check whether retrieval returns the *current* fact first and
whether stale facts leak into the top results.

Strategies compared:
  vector_only      - plain vector similarity over everything (typical "RAG memory")
  hybrid_no_status - keyword + vector fusion, but ignoring status
  status_aware     - memvault default: superseded excluded, proposed down-weighted

Caveat: this measures retrieval *given that supersession was recorded correctly*. Whether
models record supersession reliably is a separate, harder question (see eval/README.md).

Usage:
  MEMVAULT_DATABASE_URL=... python eval/run_stale_facts.py [--keep]
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from sqlalchemy import delete  # noqa: E402

from memvault import service  # noqa: E402
from memvault.db import session_scope  # noqa: E402
from memvault.models import Memory  # noqa: E402

STRATEGIES = {
    "vector_only": dict(mode="vector", include_superseded=True, status_aware=False),
    "hybrid_no_status": dict(mode="hybrid", include_superseded=True, status_aware=False),
    "status_aware": dict(mode="hybrid", include_superseded=False, status_aware=True),
}
PREFIX = "eval-stale-"


def load(path: Path) -> list[dict]:
    return json.loads(path.read_text())


def seed(db, scenario: dict) -> list[int]:
    project = PREFIX + scenario["id"]
    ids: list[int] = []
    for event in scenario["events"]:
        memory, _ = service.save_memory(
            db,
            project=project,
            content=event["content"],
            kind=event.get("kind", "fact"),
            status=event.get("status", "verified"),
            supersedes=[ids[i] for i in event.get("supersedes", [])],
            source="eval",
        )
        ids.append(memory.id)
    return ids


def evaluate(scenarios: list[dict], k: int = 3) -> dict[str, dict[str, float]]:
    totals = {name: {"top1": 0, "stale_at_k": 0} for name in STRATEGIES}
    with session_scope() as db:
        db.execute(delete(Memory).where(Memory.project.like(PREFIX + "%")))
        for sc in scenarios:
            ids = seed(db, sc)
            current, stale = ids[sc["current"]], {ids[i] for i in sc["stale"]}
            for name, opts in STRATEGIES.items():
                hits = service.search(
                    db, project=PREFIX + sc["id"], query=sc["query"], limit=k, **opts
                )
                ranked = [h.memory.id for h in hits]
                totals[name]["top1"] += int(bool(ranked) and ranked[0] == current)
                totals[name]["stale_at_k"] += int(bool(stale & set(ranked)))
    n = len(scenarios)
    return {name: {m: v / n for m, v in t.items()} for name, t in totals.items()}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--scenarios", default=str(ROOT / "eval/scenarios/stale_facts.json"))
    parser.add_argument("-k", type=int, default=3)
    parser.add_argument("--keep", action="store_true", help="keep eval memories afterwards")
    args = parser.parse_args()

    scenarios = load(Path(args.scenarios))
    results = evaluate(scenarios, k=args.k)

    print(f"Scenarios: {len(scenarios)}   k={args.k}\n")
    print(f"{'strategy':<18} {'current fact top-1':>20} {f'stale in top-{args.k}':>16}")
    for name, r in results.items():
        print(f"{name:<18} {r['top1']:>20.0%} {r['stale_at_k']:>16.0%}")

    if not args.keep:
        with session_scope() as db:
            db.execute(delete(Memory).where(Memory.project.like(PREFIX + "%")))


if __name__ == "__main__":
    main()
