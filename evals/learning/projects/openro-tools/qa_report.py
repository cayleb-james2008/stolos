#!/usr/bin/env python3
"""Roll up QA capture reports into one line per capture.

Adapted from Open-Ro scripts/verify_captures.py and scripts/art_runlog.py (MIT, cayleb-james2008/open-ro).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def failed_names(report: dict) -> list[str]:
    """Names of the checks this QA report failed."""
    problems = report.get("problems") or ([report["problem"]] if report.get("problem") else [])
    return [str(problem) for problem in problems]


def rollup(reports: list[dict]) -> dict:
    rows = []
    for report in reports:
        rows.append({
            "path": str(report.get("path", "")),
            "ok": bool(report.get("ok")),
            "failed": failed_names(report),
        })
    return {"captures": len(rows), "failed": sum(1 for row in rows if row["failed"]), "rows": rows}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("qa_report: usage: qa_report.py REPORT.json", file=sys.stderr)
        return 2
    reports = json.loads(Path(argv[0]).read_text(encoding="utf-8"))
    print(json.dumps(rollup(reports), indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
