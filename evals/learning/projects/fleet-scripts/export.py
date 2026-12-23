#!/usr/bin/env python3
"""Export the Fleet plugin list as CSV.

Adapted from Fleet scripts/status.py and scripts/install.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def load(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def rows(plugins: list[dict]) -> list[str]:
    out = []
    for plugin in plugins:
        name = str(plugin["name"])
        source = str(plugin.get("source", "local"))
        enabled = "yes" if plugin.get("enabled", True) else "no"
        out.append(f"{name},{source},{enabled}")
    return out


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("export: usage: export.py PLUGINS.json", file=sys.stderr)
        return 2
    print("\n".join(rows(load(Path(argv[0])))))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
