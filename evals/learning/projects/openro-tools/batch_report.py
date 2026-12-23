#!/usr/bin/env python3
"""Build a batch summary for several captures in one run.

Adapted from Open-Ro scripts/art_runlog.py and scripts/character_art_release.py (MIT, cayleb-james2008/open-ro).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def load(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def failed_names(report: dict) -> list[str]:
    """Names of the checks this capture failed."""
    problems = report.get("problems") or ([report["problem"]] if report.get("problem") else [])
    return [str(problem) for problem in problems]


def summarize(reports: list[dict]) -> dict:
    rows = [{"path": str(r.get("path", "")), "failed": failed_names(r)} for r in reports]
    return {"captures": len(rows), "rows": rows}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("batch_report: usage: batch_report.py REPORTS.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
