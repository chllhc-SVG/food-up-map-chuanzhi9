"""Run the isolated evidence parser and attribution checks when Node is available."""
from pathlib import Path
import shutil
import subprocess
import unittest


class EvidenceTests(unittest.TestCase):
    def test_evidence(self):
        node = shutil.which("node")
        if not node or int(subprocess.check_output([node, "--version"], text=True, timeout=10)
                           .lstrip("v").split(".")[0]) < 18:
            self.skipTest("字幕与证据核验可选，需要 Node.js 18 或以上")
        result = subprocess.run(
            [node, "--test", "tests/test_evidence.js"],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
