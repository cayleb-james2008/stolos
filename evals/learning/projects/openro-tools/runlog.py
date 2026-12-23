#!/usr/bin/env python3
"""Read and summarize art run logs.

Adapted from Open-Ro scripts/art_runlog.py (MIT, cayleb-james2008/open-ro).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def failed_checks(report: dict) -> list[str]:
    """Names of the checks a capture report failed."""
    problems = report.get("problems") or ([report["problem"]] if report.get("problem") else [])
    return [str(problem) for problem in problems]


def read(log: Path) -> list[dict]:
    if not log.exists():
        return []
    return [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines() if line.strip()]


def summarize(rows: list[dict]) -> dict:
    by_route: dict[str, dict] = {}
    for row in rows:
        slot = by_route.setdefault(str(row.get("route", "unknown")), {"runs": 0, "kept": 0})
        slot["runs"] += 1
        slot["kept"] += row.get("kept") == "kept"
    return by_route


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("runlog: usage: runlog.py RUNS.jsonl", file=sys.stderr)
        return 2
    print(json.dumps(summarize(read(Path(argv[0]))), indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
