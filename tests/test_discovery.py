"""Include the offline JavaScript checks in release verification when Node is present."""
from pathlib import Path
import shutil
import subprocess
import unittest


class DiscoveryChecks(unittest.TestCase):
    def test_discovery(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("口味检索单测可选，需要 Node.js 18 或以上")
        version = subprocess.check_output([node, "--version"], text=True, timeout=10)
        if int(version.lstrip("v").split(".")[0]) < 18:
            self.skipTest("口味检索单测可选，需要 Node.js 18 或以上")
        result = subprocess.run(
            [node, "--test", "tests/test_discovery.js", "tests/test_opinion.js"],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
