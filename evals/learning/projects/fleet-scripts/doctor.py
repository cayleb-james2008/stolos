#!/usr/bin/env python3
"""Check installed apps against a small JSON config.

Adapted from Fleet scripts/status.py and scripts/guard.py (MIT, cayleb-james2008/fleet).
The config lists apps and the command each one needs:

    {"apps": [{"name": "opencode", "command": "opencode"}, ...]}
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def check_apps(config: dict) -> list[tuple[str, bool, str]]:
    rows = []
    for app in config.get("apps", []):
        name = str(app.get("name", "app"))
        command = str(app.get("command", name))
        found = shutil.which(command)
        rows.append((name, bool(found), found or "not found"))
    return rows


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("doctor: usage: doctor.py CONFIG.json", file=sys.stderr)
        return 2
    config = load(Path(argv[0]))
    for name, ok, where in check_apps(config):
        print(f"{name}: {'ok' if ok else 'missing'} ({where})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
