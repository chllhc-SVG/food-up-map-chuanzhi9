"""Include the independent two-stop comparison in offline release checks."""
from pathlib import Path
import shutil
import subprocess
import unittest


class PlannerChecks(unittest.TestCase):
    def test_planner(self):
        node = shutil.which("node")
        if not node or int(subprocess.check_output([node, "--version"], text=True, timeout=10)
                           .strip().lstrip("v").split(".")[0]) < 18:
            self.skipTest("两站联合选店单测需要 Node.js 18 或以上")
        result = subprocess.run(
            [node, "--test", "tests/test_planner.js"],
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
