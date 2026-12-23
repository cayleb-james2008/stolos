#!/usr/bin/env python3
"""Build a review summary from one capture check report.

Adapted from Open-Ro scripts/verify_captures.py and scripts/art_runlog.py (MIT, cayleb-james2008/open-ro).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def summarize(report: dict) -> dict:
    return {
        "path": str(report.get("path", "")),
        "ok": bool(report.get("ok")),
        "problems": len(report.get("problems") or ([report["problem"]] if report.get("problem") else [])),
    }


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("review_report: usage: review_report.py CHECK.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
