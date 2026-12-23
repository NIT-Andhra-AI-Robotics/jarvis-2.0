import logging
import unittest
from unittest.mock import patch

from fastmcp.exceptions import ToolError

import backend.agent.mcp_client as mcp_client_mod
from backend.agent.mcp_client import MCPClient
from tests.test_utils import ensure_mcp_path

ensure_mcp_path()
import server as mcp_server  # noqa: E402


class TestMCPClient(unittest.IsolatedAsyncioTestCase):
    async def test_get_tools_transforms_registered_tools_and_empty_description_fallback(self):
        with patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp):
            client = MCPClient()
            tools = await client.get_tools()

        by_name = {entry["function"]["name"]: entry for entry in tools}
        self.assertEqual(
            set(by_name),
            {"add", "run_code", "web_search", "search_documents", "ask_documents"},
        )

        add_tool = by_name["add"]
        self.assertEqual(add_tool["type"], "function")
        self.assertEqual(add_tool["function"]["description"], "")
        self.assertEqual(add_tool["function"]["parameters"]["required"], ["a", "b"])
        self.assertEqual(
            set(add_tool["function"]["parameters"]["properties"]),
            {"a", "b"},
        )

        search_tool = by_name["web_search"]
        self.assertEqual(search_tool["type"], "function")
        self.assertIn("Search public references", search_tool["function"]["description"])
        self.assertIn("query", search_tool["function"]["parameters"]["properties"])

    async def test_execute_tool_calls_real_add_tool_and_supports_multiple_calls(self):
        with patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp):
            client = MCPClient()
            tools = await client.get_tools()
            self.assertEqual(len(tools), 5)

            first = await client.execute_tool("add", {"a": 24, "b": 6})
            second = await client.execute_tool("add", {"a": -5, "b": 12})

        self.assertEqual(first.structured_content, {"result": 30})
        self.assertEqual(first.data, 30)
        self.assertEqual(second.structured_content, {"result": 7})
        self.assertEqual(second.data, 7)

    async def test_execute_tool_propagates_unknown_tool_and_validation_errors(self):
        with patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp):
            client = MCPClient()

            with self.assertRaises(ToolError):
                await client.execute_tool("does_not_exist", {})

            with self.assertLogs("fastmcp", level=logging.WARNING):
                with self.assertRaises(ToolError):
                    await client.execute_tool("add", {"a": "not-an-int", "b": 2})
