#!/usr/bin/env python3
"""Summarize a Fleet run log stored as one JSON object per line.

Adapted from Fleet scripts/status.py and scripts/feedback.py (MIT, cayleb-james2008/fleet).
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path


def read_rows(path: Path) -> list[dict]:
    rows: list[dict] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            row = json.loads(line)
            if isinstance(row, dict):
                rows.append(row)
    return rows


def summarize(rows: list[dict]) -> dict:
    words = Counter(str(row.get("word", "UNKNOWN")) for row in rows)
    ok = sum(1 for row in rows if row.get("word") in ("VERIFIED", "ANSWERED"))
    return {"runs": len(rows), "right": ok, "words": dict(sorted(words.items()))}


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("report: usage: report.py RUNS.jsonl", file=sys.stderr)
        return 2
    print(json.dumps(summarize(read_rows(Path(argv[0]))), sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
