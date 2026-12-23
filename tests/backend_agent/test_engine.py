import json
import logging
import unittest
from unittest.mock import patch

from fastmcp import FastMCP
from fastmcp.tools import ToolResult
from mcp.types import TextContent

import backend.agent.mcp_client as mcp_client_mod
from backend.agent.engine import AgentEngine
from backend.agent.mcp_client import MCPClient
from backend.llm.client import LLMClient
from tests.test_utils import (
    ensure_mcp_path,
    make_text_completion,
    make_tool_call,
    make_tool_completion,
    patch_async_openai,
)

ensure_mcp_path()
import server as mcp_server  # noqa: E402


def _build_fallback_test_server() -> FastMCP:
    app = FastMCP("AgentTestServer")

    @app.tool
    def add(a: int, b: int) -> int:
        return a + b

    @app.tool
    def raw_note(label: str) -> ToolResult:
        """Return unstructured content blocks without structured_content."""
        return ToolResult(
            content=[TextContent(type="text", text=f"note:{label}")],
            structured_content=None,
        )

    @app.tool
    def broken_tool() -> str:
        raise ValueError("tool boom")

    return app


class TestAgentEngine(unittest.IsolatedAsyncioTestCase):
    async def test_format_tool_result_serializes_json_payload(self):
        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai(),
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient())
                formatted = engine.format_tool_result("call_99", {"result": 30, "ok": True})
            finally:
                await llm.close()

        self.assertEqual(formatted["role"], "tool")
        self.assertEqual(formatted["tool_call_id"], "call_99")
        self.assertEqual(json.loads(formatted["content"]), {"result": 30, "ok": True})

    async def test_run_returns_direct_text_response_without_tool_calls(self):
        initial_messages = [
            {"role": "system", "content": "You are Jarvis."},
            {"role": "user", "content": "Say hi."},
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai([make_text_completion("Hello there!")]) as fake_openai,
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient())
                answer, updated = await engine.run(initial_messages)
            finally:
                await llm.close()

        self.assertEqual(answer, "Hello there!")
        self.assertEqual(len(initial_messages), 2)
        self.assertEqual(len(fake_openai.requests), 1)
        self.assertEqual(
            {tool["function"]["name"] for tool in fake_openai.requests[0].tools},
            {"add", "run_code", "web_search", "search_documents", "ask_documents"},
        )
        self.assertEqual(
            updated,
            [
                *initial_messages,
                {"role": "assistant", "content": "Hello there!"},
            ],
        )

    async def test_run_executes_single_round_tool_call_with_real_mcp_server(self):
        initial_messages = [
            {"role": "system", "content": "You are Jarvis."},
            {"role": "user", "content": "Compute 19 + 23."},
        ]
        scripted = [
            make_tool_completion([make_tool_call("add", {"a": 19, "b": 23}, call_id="call_add_1")]),
            make_text_completion("19 + 23 equals 42."),
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai(scripted) as fake_openai,
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient())
                answer, updated = await engine.run(initial_messages)
            finally:
                await llm.close()

        self.assertEqual(answer, "19 + 23 equals 42.")
        self.assertEqual(len(fake_openai.requests), 2)

        second_round_messages = fake_openai.requests[1].messages
        self.assertEqual(len(second_round_messages), 4)
        self.assertEqual(second_round_messages[2]["role"], "assistant")
        self.assertEqual(second_round_messages[3]["role"], "tool")
        self.assertEqual(second_round_messages[3]["tool_call_id"], "call_add_1")
        self.assertEqual(json.loads(second_round_messages[3]["content"]), {"result": 42})

        self.assertEqual(len(updated), 5)
        self.assertEqual(updated[-1], {"role": "assistant", "content": "19 + 23 equals 42."})

    async def test_run_multi_round_loop_covers_structured_and_content_fallback(self):
        test_server = _build_fallback_test_server()
        initial_messages = [{"role": "user", "content": "Run add and raw_note, then add again."}]
        scripted = [
            make_tool_completion(
                [
                    make_tool_call("add", {"a": 10, "b": 5}, call_id="c1"),
                    make_tool_call("raw_note", {"label": "alpha"}, call_id="c2"),
                ]
            ),
            make_tool_completion([make_tool_call("add", {"a": 15, "b": 2}, call_id="c3")]),
            make_text_completion("Done: 15, note:alpha, and 17."),
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", test_server),
            patch_async_openai(scripted) as fake_openai,
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient(), max_rounds=5)
                answer, updated = await engine.run(initial_messages)
            finally:
                await llm.close()

        self.assertEqual(answer, "Done: 15, note:alpha, and 17.")
        self.assertEqual(len(fake_openai.requests), 3)

        round2_msgs = fake_openai.requests[1].messages
        self.assertEqual(json.loads(round2_msgs[2]["content"]), {"result": 15})

        fallback_payload = json.loads(round2_msgs[3]["content"])
        self.assertIsInstance(fallback_payload, list)
        self.assertEqual(len(fallback_payload), 1)
        self.assertEqual(fallback_payload[0]["type"], "text")
        self.assertEqual(fallback_payload[0]["text"], "note:alpha")

        round3_msgs = fake_openai.requests[2].messages
        self.assertEqual(json.loads(round3_msgs[5]["content"]), {"result": 17})
        self.assertEqual(updated[-1], {"role": "assistant", "content": "Done: 15, note:alpha, and 17."})

    async def test_run_raises_runtime_error_when_max_rounds_exceeded(self):
        scripted = [
            make_tool_completion([make_tool_call("add", {"a": 1, "b": 1}, call_id="c1")]),
            make_tool_completion([make_tool_call("add", {"a": 2, "b": 2}, call_id="c2")]),
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai(scripted) as fake_openai,
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient(), max_rounds=2)
                with self.assertRaisesRegex(RuntimeError, "Maximum rounds reached"):
                    await engine.run([{"role": "user", "content": "Loop forever"}])
            finally:
                await llm.close()

        self.assertEqual(len(fake_openai.requests), 2)

    async def test_run_returns_tool_error_payload_for_malformed_json_in_tool_arguments(self):
        scripted = [
            make_tool_completion([make_tool_call("add", "{not valid json", call_id="bad_json")]),
            make_text_completion("Please provide valid arguments."),
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai(scripted) as fake_openai,
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient())
                answer, updated = await engine.run([{"role": "user", "content": "Bad tool args"}])
            finally:
                await llm.close()

        self.assertEqual(answer, "Please provide valid arguments.")
        self.assertEqual(len(fake_openai.requests), 2)
        tool_payload = json.loads(fake_openai.requests[1].messages[2]["content"])
        self.assertIsInstance(tool_payload.get("error"), str)
        self.assertTrue(tool_payload["error"])
        self.assertEqual(updated[-1], {"role": "assistant", "content": "Please provide valid arguments."})

    async def test_run_returns_tool_error_payload_on_mcp_execution_error(self):
        test_server = _build_fallback_test_server()
        scripted = [
            make_tool_completion([make_tool_call("broken_tool", {}, call_id="call_err")]),
            make_text_completion("The tool failed."),
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", test_server),
            patch_async_openai(scripted) as fake_openai,
        ):
            llm = LLMClient()
            try:
                engine = AgentEngine(llm, MCPClient())
                with self.assertLogs("fastmcp", level=logging.ERROR):
                    answer, _ = await engine.run([{"role": "user", "content": "Trigger tool error"}])
            finally:
                await llm.close()

        self.assertEqual(answer, "The tool failed.")
        self.assertEqual(len(fake_openai.requests), 2)
        tool_payload = json.loads(fake_openai.requests[1].messages[2]["content"])
        self.assertIn("tool boom", tool_payload.get("error", ""))
