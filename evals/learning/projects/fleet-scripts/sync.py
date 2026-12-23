#!/usr/bin/env python3
"""List configured remotes from a small JSON file.

Adapted from Fleet scripts/status.py and scripts/install.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


def load(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))


def summarize(remotes: list[dict]) -> dict:
    names = sorted(str(remote.get("name", "")) for remote in remotes)
    return {"remotes": len(remotes), "names": names}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("sync: usage: sync.py REMOTES.json", file=sys.stderr)
        return 2
    print(json.dumps(summarize(load(Path(argv[0]))), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
