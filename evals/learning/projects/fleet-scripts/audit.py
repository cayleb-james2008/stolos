#!/usr/bin/env python3
"""Count the assets recorded in a release lock file.

Adapted from Fleet scripts/ratchet.py and scripts/guard.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def summarize(lock: dict) -> dict:
    assets = lock.get("assets") or {}
    return {"assets": len(assets)}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("audit: usage: audit.py LOCK.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
