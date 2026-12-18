import json
import unittest
from unittest.mock import patch

import backend.llm.client as llm_client_mod
from backend.config import LLM_BASE_URL, MODEL
from backend.llm.client import LLMClient
from tests.test_utils import (
    make_text_completion,
    make_tool_call,
    make_tool_completion,
    patch_async_openai,
)


class TestLLMClient(unittest.IsolatedAsyncioTestCase):
    async def test_init_configures_async_openai_with_ollama_defaults(self):
        with patch_async_openai() as fake_openai:
            client = LLMClient()
            try:
                self.assertEqual(len(fake_openai.init_calls), 1)
                self.assertEqual(
                    fake_openai.init_calls[0],
                    {"args": (), "base_url": LLM_BASE_URL, "api_key": "ollama"},
                )
            finally:
                await client.close()

            self.assertTrue(fake_openai.all_closed)

    async def test_init_and_generate_use_module_config_bindings(self):
        custom_url = "http://127.0.0.1:19999/v1"
        custom_model = "custom-test-model:latest"
        messages = [{"role": "user", "content": "ping"}]
        tools = []

        with (
            patch.object(llm_client_mod, "LLM_BASE_URL", custom_url),
            patch.object(llm_client_mod, "MODEL", custom_model),
            patch_async_openai([make_text_completion("pong", model=custom_model)]) as fake_openai,
        ):
            client = LLMClient()
            try:
                reply = await client.generate(messages, tools)
            finally:
                await client.close()

        self.assertEqual(fake_openai.init_calls[0]["base_url"], custom_url)
        self.assertEqual(fake_openai.requests[0].model, custom_model)
        self.assertEqual(reply.content, "pong")

    async def test_generate_sends_messages_and_tools_payload_and_returns_text_message(self):
        messages = [
            {"role": "system", "content": "You are Jarvis, a helpful assistant."},
            {"role": "user", "content": "Say hello."},
        ]
        tools = [
            {
                "type": "function",
                "function": {
                    "name": "add",
                    "description": "Add two integers.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "a": {"type": "integer"},
                            "b": {"type": "integer"},
                        },
                        "required": ["a", "b"],
                    },
                },
            }
        ]

        with patch_async_openai([make_text_completion("Hello! How can I help?")]) as fake_openai:
            client = LLMClient()
            try:
                message = await client.generate(messages, tools)
            finally:
                await client.close()

        self.assertEqual(len(fake_openai.requests), 1)
        recorded = fake_openai.requests[0]
        self.assertEqual(recorded.model, MODEL)
        self.assertEqual(recorded.messages, messages)
        self.assertEqual(recorded.tools, tools)

        self.assertEqual(message.role, "assistant")
        self.assertEqual(message.content, "Hello! How can I help?")
        self.assertIsNone(message.tool_calls)
        self.assertEqual(
            message.model_dump(exclude_none=True),
            {"role": "assistant", "content": "Hello! How can I help?"},
        )

    async def test_generate_returns_tool_calls_message_with_serialized_arguments(self):
        messages = [{"role": "user", "content": "What is 24 + 6?"}]
        completion = make_tool_completion(
            [make_tool_call("add", {"a": 24, "b": 6}, call_id="call_add_42")]
        )

        with patch_async_openai([completion]):
            client = LLMClient()
            try:
                message = await client.generate(messages, [])
            finally:
                await client.close()

        self.assertIsNone(message.content)
        self.assertIsNotNone(message.tool_calls)
        self.assertEqual(len(message.tool_calls), 1)

        call = message.tool_calls[0]
        self.assertEqual(call.id, "call_add_42")
        self.assertEqual(call.function.name, "add")
        self.assertEqual(json.loads(call.function.arguments), {"a": 24, "b": 6})

        dumped = message.model_dump(exclude_none=True)
        self.assertEqual(dumped["role"], "assistant")
        self.assertNotIn("content", dumped)
        self.assertEqual(dumped["tool_calls"][0]["function"]["name"], "add")

    async def test_generate_advances_sequential_calls_and_propagates_errors(self):
        err = RuntimeError("upstream LLM connection error")
        with patch_async_openai([make_text_completion("first"), err]) as fake_openai:
            client = LLMClient()
            try:
                first = await client.generate([{"role": "user", "content": "1"}], [])
                self.assertEqual(first.content, "first")

                with self.assertRaisesRegex(RuntimeError, "upstream LLM connection error"):
                    await client.generate([{"role": "user", "content": "2"}], [])
            finally:
                await client.close()

        self.assertEqual(len(fake_openai.requests), 2)
        self.assertEqual(fake_openai.requests[0].messages[0]["content"], "1")
        self.assertEqual(fake_openai.requests[1].messages[0]["content"], "2")

    async def test_close_closes_underlying_client_and_blocks_further_generation(self):
        with patch_async_openai([make_text_completion("after close")]) as fake_openai:
            client = LLMClient()
            await client.close()

            self.assertTrue(fake_openai.all_closed)
            self.assertEqual(fake_openai.clients[0].close_count, 1)

            with self.assertRaises(RuntimeError):
                await client.generate([{"role": "user", "content": "ping"}], [])
