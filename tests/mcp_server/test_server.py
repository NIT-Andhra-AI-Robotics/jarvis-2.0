import logging
import os
import unittest
from unittest.mock import patch

from aiohttp import web
from fastmcp import Client
from fastmcp.exceptions import ToolError

from backend.config import MODEL as BACKEND_MODEL
from tests.test_utils import LoopbackServer, allow_loopback_http, ensure_mcp_path

ensure_mcp_path()
import config as mcp_config  # noqa: E402
import server as mcp_server  # noqa: E402
import tools.web_search as web_search_mod  # noqa: E402


class TestMCPConfig(unittest.TestCase):
    def test_mcp_model_is_configured_and_aligned_with_backend(self):
        self.assertIsInstance(mcp_config.MODEL, str)
        self.assertTrue(mcp_config.MODEL.strip())
        self.assertEqual(mcp_config.MODEL, BACKEND_MODEL)


class TestMCPServer(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        web_search_mod.cache.clear()
        self.addCleanup(web_search_mod.cache.clear)

    async def test_server_registers_add_and_web_search_with_expected_schemas(self):
        self.assertEqual(mcp_server.mcp.name, "Jarvis")

        async with Client(mcp_server.mcp) as client:
            tools = await client.list_tools()

        by_name = {tool.name: tool for tool in tools}
        self.assertEqual(
            set(by_name),
            {"add", "run_code", "web_search", "search_documents", "ask_documents"},
        )

        add_tool = by_name["add"]
        self.assertIsNone(add_tool.description)
        self.assertEqual(add_tool.input_schema["required"], ["a", "b"])
        self.assertEqual(
            add_tool.input_schema["properties"],
            {"a": {"type": "integer"}, "b": {"type": "integer"}},
        )

        sandbox_tool = by_name["run_code"]
        self.assertEqual(sandbox_tool.input_schema["required"], ["language", "code"])

        docs_search_tool = by_name["search_documents"]
        self.assertEqual(docs_search_tool.input_schema["required"], ["query"])

        docs_ask_tool = by_name["ask_documents"]
        self.assertEqual(docs_ask_tool.input_schema["required"], ["question"])

        search_tool = by_name["web_search"]
        self.assertIn("Search public references.", search_tool.description or "")
        self.assertIn("untrusted", search_tool.description or "")
        self.assertEqual(search_tool.input_schema["required"], ["query"])
        query_schema = search_tool.input_schema["properties"]["query"]
        self.assertEqual(query_schema["type"], "string")
        self.assertEqual(query_schema["minLength"], 1)
        self.assertEqual(query_schema["maxLength"], 300)
        max_results_schema = search_tool.input_schema["properties"]["max_results"]
        self.assertEqual(max_results_schema["type"], "integer")
        self.assertEqual(max_results_schema["minimum"], 1)
        self.assertEqual(max_results_schema["maximum"], 5)
        self.assertEqual(max_results_schema["default"], 5)

    async def test_in_memory_client_executes_add_and_web_search_via_loopback(self):
        async def handle_page(request):
            return web.Response(
                text=(
                    "<html><head><title>ESP32 Reference</title></head>"
                    "<body><main>ESP32 dual-core MCU runs up to 240 MHz.</main></body></html>"
                ),
                content_type="text/html",
                charset="utf-8",
            )

        async def handle_searx(request):
            return web.json_response(
                {
                    "results": [
                        {
                            "url": "http://docs.example/esp32",
                            "title": "ESP32 Docs",
                            "content": "ESP32 snippet",
                        }
                    ]
                }
            )

        site = await self.enterAsyncContext(LoopbackServer({"/esp32": handle_page}))
        searx = await self.enterAsyncContext(LoopbackServer({"/search": handle_searx}))

        with (
            patch.dict(
                os.environ,
                {"WEB_SEARCH_PROVIDER": "searxng", "SEARXNG_URL": searx.base_url},
            ),
            allow_loopback_http(host_ports={"docs.example": site.port}),
        ):
            async with Client(mcp_server.mcp) as client:
                addition = await client.call_tool("add", {"a": 14, "b": 28})
                self.assertEqual(addition.data, 42)
                self.assertEqual(addition.structured_content, {"result": 42})

                search = await client.call_tool(
                    "web_search",
                    {"query": "  esp32 mhz  ", "max_results": 2},
                )

        payload = search.structured_content
        self.assertIsInstance(payload, dict)
        self.assertEqual(payload["query"], "esp32 mhz")
        self.assertIsNone(payload["error"])
        self.assertEqual(len(payload["results"]), 1)
        result = payload["results"][0]
        self.assertEqual(result["title"], "ESP32 Reference")
        self.assertEqual(result["url"], "http://docs.example/esp32")
        self.assertIn("240 MHz", result["cleaned_text"])
        self.assertTrue(result["cleaned_text"].startswith('<web_result source="http://docs.example/esp32">'))
        self.assertFalse(result["injection_flagged"])

    async def test_in_memory_client_enforces_fastmcp_parameter_validation(self):
        invalid_calls = [
            {"query": ""},
            {"query": "x" * 301},
            {"query": "esp32", "max_results": 0},
            {"query": "esp32", "max_results": 6},
            {"query": "esp32", "max_results": True},
        ]

        async with Client(mcp_server.mcp) as client:
            for args in invalid_calls:
                with self.subTest(args=args):
                    with self.assertLogs("fastmcp", level=logging.WARNING):
                        with self.assertRaises(ToolError):
                            await client.call_tool("web_search", args)
