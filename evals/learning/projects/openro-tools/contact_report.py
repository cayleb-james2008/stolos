#!/usr/bin/env python3
"""Build a contact sheet summary from one capture check report.

Adapted from Open-Ro scripts/verify_captures.py and scripts/character_art_release.py (MIT, cayleb-james2008/open-ro).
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
        "frames": len(report.get("frames") or []),
    }


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("contact_report: usage: contact_report.py CHECK.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), indent=1, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
