import json
import unittest
from unittest.mock import patch

import backend.agent.mcp_client as mcp_client_mod
from backend.agent.engine import AgentEngine
from backend.agent.mcp_client import MCPClient
from backend.chat import chat
from backend.database.messages import get_messages
from backend.database.sessions import create_session
from backend.llm.client import LLMClient
from tests.test_utils import (
    ensure_mcp_path,
    make_text_completion,
    make_tool_call,
    make_tool_completion,
    patch_async_openai,
    temp_db,
)

ensure_mcp_path()
import server as mcp_server  # noqa: E402


class TestChatWorkflow(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db_path = await self.enterAsyncContext(temp_db())

    async def test_chat_rejects_unknown_session_before_calling_llm(self):
        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai([make_text_completion("should not run")]) as fake_openai,
        ):
            llm = LLMClient()
            try:
                agent = AgentEngine(llm, MCPClient())
                with self.assertRaisesRegex(ValueError, "Invalid session"):
                    await chat(agent, "nonexistent-session", "Hello?")
            finally:
                await llm.close()

        self.assertEqual(fake_openai.requests, [])

    async def test_chat_first_turn_direct_reply_persists_delta_without_system_message(self):
        session_id = await create_session()

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai([make_text_completion("Hello! Ready to help.")]) as fake_openai,
        ):
            llm = LLMClient()
            try:
                agent = AgentEngine(llm, MCPClient())
                answer = await chat(agent, session_id, "Hi Jarvis")
            finally:
                await llm.close()

        self.assertEqual(answer, "Hello! Ready to help.")
        self.assertEqual(len(fake_openai.requests), 1)
        self.assertEqual(
            fake_openai.requests[0].messages,
            [
                {"role": "system", "content": "You are Jarvis, a helpful assistant."},
                {"role": "user", "content": "Hi Jarvis"},
            ],
        )

        stored = await get_messages(session_id)
        self.assertEqual(
            stored,
            [
                {"role": "user", "content": "Hi Jarvis"},
                {"role": "assistant", "content": "Hello! Ready to help."},
            ],
        )

    async def test_chat_persists_tool_calls_and_replays_history_across_turns(self):
        session_a = await create_session()
        session_b = await create_session()

        scripted = [
            make_tool_completion([make_tool_call("add", {"a": 24, "b": 6}, call_id="call_add_1")]),
            make_text_completion("24 + 6 is 30."),
            make_text_completion("Session B response."),
            make_text_completion("Your previous sum was 30."),
        ]

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai(scripted) as fake_openai,
        ):
            llm = LLMClient()
            try:
                agent = AgentEngine(llm, MCPClient())
                ans_a1 = await chat(agent, session_a, "What is 24 + 6?")
                ans_b1 = await chat(agent, session_b, "Separate session question")
                ans_a2 = await chat(agent, session_a, "Repeat that sum")
            finally:
                await llm.close()

        self.assertEqual(ans_a1, "24 + 6 is 30.")
        self.assertEqual(ans_b1, "Session B response.")
        self.assertEqual(ans_a2, "Your previous sum was 30.")

        # Request index 3 is Turn 2 of session_a: system once + session_a Turn 1 (4 msgs) + new user msg
        turn_2_msgs = fake_openai.requests[3].messages
        self.assertEqual(len(turn_2_msgs), 6)
        self.assertEqual(
            turn_2_msgs[0],
            {"role": "system", "content": "You are Jarvis, a helpful assistant."},
        )
        self.assertEqual(sum(1 for m in turn_2_msgs if m.get("role") == "system"), 1)
        self.assertEqual(turn_2_msgs[1], {"role": "user", "content": "What is 24 + 6?"})
        self.assertEqual(turn_2_msgs[2]["role"], "assistant")
        self.assertEqual(turn_2_msgs[3]["role"], "tool")
        self.assertEqual(json.loads(turn_2_msgs[3]["content"]), {"result": 30})
        self.assertEqual(turn_2_msgs[4], {"role": "assistant", "content": "24 + 6 is 30."})
        self.assertEqual(turn_2_msgs[5], {"role": "user", "content": "Repeat that sum"})

        history_a = await get_messages(session_a)
        self.assertEqual(len(history_a), 6)
        self.assertEqual(history_a[0]["content"], "What is 24 + 6?")
        self.assertEqual(history_a[-1], {"role": "assistant", "content": "Your previous sum was 30."})

        history_b = await get_messages(session_b)
        self.assertEqual(
            history_b,
            [
                {"role": "user", "content": "Separate session question"},
                {"role": "assistant", "content": "Session B response."},
            ],
        )

    async def test_chat_does_not_persist_partial_messages_when_agent_fails(self):
        session_id = await create_session()

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai([make_text_completion("Saved turn 1.")]),
        ):
            llm = LLMClient()
            try:
                agent = AgentEngine(llm, MCPClient())
                await chat(agent, session_id, "First turn")
            finally:
                await llm.close()

        before_failure = await get_messages(session_id)
        self.assertEqual(len(before_failure), 2)

        with (
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai([make_tool_completion([make_tool_call("add", {"a": 1, "b": 2})])]),
        ):
            llm = LLMClient()
            try:
                agent = AgentEngine(llm, MCPClient(), max_rounds=1)
                with self.assertRaisesRegex(RuntimeError, "Maximum rounds reached"):
                    await chat(agent, session_id, "Failing turn")
            finally:
                await llm.close()

        self.assertEqual(await get_messages(session_id), before_failure)
