#!/usr/bin/env python3
"""Verify that every file in a release lock still has its recorded hash.

Adapted from Fleet scripts/ratchet.py and scripts/guard.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path


def load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def verify(lock_path: Path, root: Path) -> list[str]:
    lock = load(lock_path)
    problems: list[str] = []
    for key, entry in (lock.get("assets") or {}).items():
        relative = entry.get("path") or key
        target = (root / relative).resolve()
        if not target.is_relative_to(root.resolve()):
            problems.append(f"{key}: path outside root")
        elif not target.is_file():
            problems.append(f"{key}: missing")
        elif entry.get("sha256"):
            actual = hashlib.sha256(target.read_bytes()).hexdigest()
            if actual != entry["sha256"]:
                problems.append(f"{key}: changed")
    return problems


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("lock")
    parser.add_argument("--root", default=".")
    args = parser.parse_args(argv)
    problems = verify(Path(args.lock), Path(args.root))
    for problem in problems:
        print(problem)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
