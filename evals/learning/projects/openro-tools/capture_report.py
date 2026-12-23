#!/usr/bin/env python3
"""Build a capture summary from verify_captures.py check JSON.

Adapted from Open-Ro scripts/verify_captures.py (MIT, cayleb-james2008/open-ro).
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
        "meta": dict(report.get("meta") or {}),
    }


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("capture_report: usage: capture_report.py CHECK.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
