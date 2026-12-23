#!/usr/bin/env python3
"""Report unused settings entries from a small JSON file.

Adapted from Fleet scripts/status.py and scripts/install.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def summarize(settings: dict) -> dict:
    keep = list(settings.get("keep") or [])
    unused = [str(item) for item in (settings.get("unused") or [])]
    return {"keep": len(keep), "unused": len(unused)}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("cleanup: usage: cleanup.py SETTINGS.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
