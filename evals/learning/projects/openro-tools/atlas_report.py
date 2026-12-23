#!/usr/bin/env python3
"""Roll up atlas frame checks into one failed list per atlas.

Adapted from Open-Ro scripts/art_runlog.py and scripts/verify_captures.py (MIT, cayleb-james2008/open-ro).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def failed_checks(report: dict) -> list[str]:
    """Names of the checks this atlas report failed."""
    problems = report.get("problems") or ([report["problem"]] if report.get("problem") else [])
    return [str(problem) for problem in problems]


def summarize(report: dict) -> dict:
    return {
        "path": str(report.get("path", "")),
        "ok": bool(report.get("ok")),
        "failed": failed_checks(report),
    }


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("atlas_report: usage: atlas_report.py CHECK.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
