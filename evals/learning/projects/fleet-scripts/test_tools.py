import json
import tempfile
import unittest
from pathlib import Path

import audit
import cleanup
import export
import inventory
import report
import verify
import sync


class ToolTests(unittest.TestCase):
    def test_inventory_counts_sources(self):
        plugins = [{"name": "a", "source": "core"}, {"name": "b", "source": "core", "enabled": False}]
        self.assertEqual(inventory.summarize(plugins), {"total": 2, "enabled": 1, "sources": {"core": 2}})

    def test_report_counts_words(self):
        rows = [{"word": "VERIFIED"}, {"word": "FAILED"}]
        self.assertEqual(report.summarize(rows), {"runs": 2, "right": 1, "words": {"FAILED": 1, "VERIFIED": 1}})

    def test_verify_accepts_matching_hash(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "a.txt").write_text("hello", encoding="utf-8")
            digest = __import__("hashlib").sha256(b"hello").hexdigest()
            lock = root / "assets.lock.json"
            lock.write_text(json.dumps({"assets": {"a.txt": {"path": "a.txt", "sha256": digest}}}), encoding="utf-8")
            self.assertEqual(verify.verify(lock, root), [])

    def test_audit_counts_assets(self):
        self.assertEqual(audit.summarize({"assets": {"a.txt": {}, "b.txt": {}}}), {"assets": 2})

    def test_cleanup_counts_entries(self):
        self.assertEqual(cleanup.summarize({"keep": ["a"], "unused": ["b", "c"]}), {"keep": 1, "unused": 2})

    def test_export_writes_csv_rows(self):
        plugins = [{"name": "a", "source": "core"}, {"name": "b", "enabled": False}]
        self.assertEqual(export.rows(plugins), ["a,core,yes", "b,local,no"])

    def test_sync_lists_remote_names(self):
        remotes = [{"name": "origin"}, {"name": "backup"}]
        self.assertEqual(sync.summarize(remotes), {"remotes": 2, "names": ["backup", "origin"]})


if __name__ == "__main__":
    unittest.main()
