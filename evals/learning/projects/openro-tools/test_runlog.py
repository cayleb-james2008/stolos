import json
import tempfile
import unittest
from pathlib import Path

import runlog


class RunLogTests(unittest.TestCase):
    def test_read_skips_blank_lines_and_summarizes_routes(self):
        with tempfile.TemporaryDirectory() as tmp:
            log = Path(tmp) / "runs.jsonl"
            log.write_text(
                json.dumps({"route": "pixellab", "kept": "kept"}) + "\n\n" + json.dumps({"route": "pixellab", "kept": "redo"}) + "\n",
                encoding="utf-8",
            )
            self.assertEqual(runlog.summarize(runlog.read(log)), {"pixellab": {"runs": 2, "kept": 1}})

    def test_missing_log_reads_empty(self):
        self.assertEqual(runlog.read(Path("/nonexistent/runs.jsonl")), [])


if __name__ == "__main__":
    unittest.main()
