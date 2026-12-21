"""Integration tests connecting the FastMCP server to the sandbox runner."""

from __future__ import annotations

import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[1]
MCP_DIR = REPO_ROOT / "mcp"
for entry in (str(REPO_ROOT), str(MCP_DIR)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

from fastmcp import Client  # noqa: E402
import server as mcp_server  # noqa: E402


class MCPSandboxIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def test_mcp_exposes_run_code_schema(self):
        async with Client(mcp_server.mcp) as client:
            tools = await client.list_tools()
        by_name = {tool.name: tool for tool in tools}
        self.assertTrue({"add", "web_search", "run_code"} <= set(by_name))
        props = by_name["run_code"].input_schema.get("properties", {})
        self.assertTrue({"language", "code", "timeout_seconds", "cpu_seconds", "memory_mb"} <= set(props))

    async def test_mcp_run_code_python_cpp_and_logging(self):
        with tempfile.TemporaryDirectory() as tmp:
            log_file = Path(tmp) / "sandbox.jsonl"
            with patch.dict(os.environ, {"SANDBOX_LOG_FILE": str(log_file)}):
                async with Client(mcp_server.mcp) as client:
                    py_res = await client.call_tool(
                        "run_code",
                        {
                            "language": "python",
                            "code": "print(7 * 8)",
                            "timeout_seconds": 5,
                            "cpu_seconds": 3,
                            "memory_mb": 128,
                        },
                    )
                    py_data = py_res.structured_content
                    self.assertIsInstance(py_data, dict)
                    self.assertEqual(py_data["exit_code"], 0)
                    self.assertEqual(py_data["stdout"].strip(), "56")
                    self.assertFalse(py_data["timed_out"])
                    self.assertFalse(py_data["memory_exceeded"])
                    self.assertGreater(py_data["memory_usage"], 0)
                    self.assertGreaterEqual(py_data["execution_time"], 0.0)

                    cpp_res = await client.call_tool(
                        "run_code",
                        {
                            "language": "cpp",
                            "code": '#include <iostream>\nint main(){ std::cout << "mcp_cpp_ok\\n"; return 0; }\n',
                            "timeout_seconds": 5,
                            "memory_mb": 128,
                        },
                    )
                    cpp_data = cpp_res.structured_content
                    self.assertEqual(cpp_data["exit_code"], 0)
                    self.assertEqual(cpp_data["stdout"].strip(), "mcp_cpp_ok")

            lines = log_file.read_text(encoding="utf-8").strip().splitlines()
            self.assertEqual(len(lines), 2)
            first = json.loads(lines[0])
            self.assertEqual(first["language"], "python")
            self.assertEqual(first["cpu_seconds"], 3)
            self.assertEqual(first["memory_mb"], 128)
            self.assertEqual(first["exit_code"], 0)

    async def test_mcp_enforces_timeout_memory_and_bounds(self):
        with tempfile.TemporaryDirectory() as tmp:
            log_file = Path(tmp) / "sandbox.jsonl"
            with patch.dict(os.environ, {"SANDBOX_LOG_FILE": str(log_file)}):
                async with Client(mcp_server.mcp) as client:
                    timeout_res = await client.call_tool(
                        "run_code",
                        {"language": "python", "code": "import time\ntime.sleep(5)", "timeout_seconds": 1},
                    )
                    self.assertTrue(timeout_res.structured_content["timed_out"])
                    self.assertEqual(timeout_res.structured_content["error"], "timeout")

                    mem_res = await client.call_tool(
                        "run_code",
                        {
                            "language": "python",
                            "code": "a = bytearray(200 * 1024 * 1024)",
                            "timeout_seconds": 5,
                            "memory_mb": 64,
                        },
                    )
                    self.assertTrue(mem_res.structured_content["memory_exceeded"])
                    self.assertEqual(mem_res.structured_content["error"], "memory_limit_exceeded")

                    with self.assertRaises(Exception):
                        await client.call_tool(
                            "run_code",
                            {"language": "python", "code": "print(1)", "timeout_seconds": 999},
                        )


if __name__ == "__main__":
    unittest.main()
