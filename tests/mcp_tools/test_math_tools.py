import unittest

from tests.test_utils import ensure_mcp_path

ensure_mcp_path()
from tools.math_tools import add  # noqa: E402


class TestMathTools(unittest.TestCase):
    def test_add_positive_negative_and_zero_cases(self):
        self.assertEqual(add(24, 6), 30)
        self.assertEqual(add(0, 0), 0)
        self.assertEqual(add(15, 0), 15)
        self.assertEqual(add(0, -9), -9)
        self.assertEqual(add(-12, -8), -20)
        self.assertEqual(add(-12, 20), 8)
