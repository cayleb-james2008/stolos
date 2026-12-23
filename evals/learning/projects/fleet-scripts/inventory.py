#!/usr/bin/env python3
"""Summarize the Fleet plugin list kept in a JSON file.

Adapted from Fleet scripts/status.py and scripts/install.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path


def load(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def summarize(plugins: list[dict]) -> dict:
    sources = Counter(str(p.get("source", "local")) for p in plugins)
    enabled = sum(1 for p in plugins if p.get("enabled", True))
    return {"total": len(plugins), "enabled": enabled, "sources": dict(sorted(sources.items()))}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("inventory: usage: inventory.py PLUGINS.json", file=sys.stderr)
        return 2
    plugins = load(Path(argv[0]))
    print(json.dumps(summarize(plugins), sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
