from contextlib import redirect_stdout
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from aiohttp import web
from fastmcp import FastMCP

from tests.test_utils import LoopbackServer, allow_loopback_http, ensure_mcp_path

ensure_mcp_path()
import client as mcp_client  # noqa: E402
import server as mcp_server  # noqa: E402
import tools.web_search as web_search_mod  # noqa: E402


def _make_client_test_server(name: str, web_search_fn=None) -> FastMCP:
    srv = FastMCP(name)

    @srv.tool
    def add(a: int, b: int) -> int:
        return a + b

    @srv.tool
    def run_code(
        language: str,
        code: str,
        timeout_seconds: int = 5,
        memory_mb: int = 128,
    ) -> dict:
        return {"exit_code": 0, "stdout": "30", "error": None}

    if web_search_fn is not None:
        srv.tool(web_search_fn, name="web_search")

    return srv


class TestMCPClientScript(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        web_search_mod.cache.clear()
        self.addCleanup(web_search_mod.cache.clear)
        self._tmp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp_dir.cleanup)
        self._log_patch = patch.dict(
            os.environ,
            {"SANDBOX_LOG_FILE": str(Path(self._tmp_dir.name) / "sandbox.jsonl")},
        )
        self._log_patch.start()
        self.addCleanup(self._log_patch.stop)

    async def test_main_succeeds_against_real_server_with_loopback_search(self):
        async def handle_page(request):
            return web.Response(
                text="<html><title>ESP32 Datasheet</title><body><main>GPIO matrix and Wi-Fi.</main></body></html>",
                content_type="text/html",
            )

        async def handle_searx(request):
            return web.json_response(
                {
                    "results": [
                        {
                            "url": "http://docs.example/esp32",
                            "title": "ESP32",
                            "content": "ESP32 snippet",
                        }
                    ]
                }
            )

        site = await self.enterAsyncContext(LoopbackServer({"/esp32": handle_page}))
        searx = await self.enterAsyncContext(LoopbackServer({"/search": handle_searx}))

        stdout = io.StringIO()
        with (
            patch.dict(
                os.environ,
                {"WEB_SEARCH_PROVIDER": "searxng", "SEARXNG_URL": searx.base_url},
            ),
            allow_loopback_http(host_ports={"docs.example": site.port}),
            redirect_stdout(stdout),
        ):
            await mcp_client.main(mcp_server.mcp, "  ESP32 datasheet  ")

        self.assertEqual(stdout.getvalue().strip(), "MCP smoke passed: add and web_search")

    async def test_main_raises_when_web_search_returns_error(self):
        with patch.dict(os.environ, {"WEB_SEARCH_PROVIDER": "unknown", "SEARXNG_URL": ""}):
            with self.assertRaisesRegex(AssertionError, "Search returned an error"):
                await mcp_client.main(mcp_server.mcp, "ESP32 datasheet")

    async def test_main_validates_tool_presence_schema_query_match_and_usable_text(self):
        missing_tool_srv = _make_client_test_server("MissingTool")

        with self.assertRaises(AssertionError):
            await mcp_client.main(missing_tool_srv, "q")

        def bad_schema(query: str) -> dict:
            return {"unexpected": True}

        bad_schema_srv = _make_client_test_server("BadSchema", bad_schema)

        with self.assertRaisesRegex(AssertionError, "Invalid search response schema"):
            await mcp_client.main(bad_schema_srv, "q")

        def mismatch(query: str) -> dict:
            return {"query": "different", "results": [], "error": None}

        mismatch_srv = _make_client_test_server("QueryMismatch", mismatch)

        with self.assertRaisesRegex(AssertionError, "Search response query mismatch"):
            await mcp_client.main(mismatch_srv, "q")

        def empty_text(query: str) -> dict:
            return {
                "query": query.strip(),
                "results": [
                    {
                        "title": "Empty",
                        "url": "https://example.com",
                        "cleaned_text": "",
                        "injection_flagged": False,
                        "stripped_patterns": [],
                    }
                ],
                "error": None,
            }

        empty_text_srv = _make_client_test_server("EmptyText", empty_text)

        with self.assertRaisesRegex(AssertionError, "No usable search text"):
            await mcp_client.main(empty_text_srv, "q")
