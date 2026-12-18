import json
import sqlite3
import unittest

from backend.database.messages import get_messages, save_message, save_messages
from backend.database.sessions import create_session
from tests.test_utils import make_tool_call, make_tool_completion, temp_db


class TestMessagesRepository(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db_path = await self.enterAsyncContext(temp_db())

    async def test_save_message_rejects_unknown_session_via_foreign_key(self):
        with self.assertRaises(sqlite3.IntegrityError):
            await save_message("unknown-session-id", {"role": "user", "content": "hello"})

    async def test_save_messages_rejects_unknown_session_via_foreign_key(self):
        with self.assertRaises(sqlite3.IntegrityError):
            await save_messages(
                "unknown-session-id",
                [{"role": "user", "content": "hello"}],
            )

        self.assertEqual(await get_messages("unknown-session-id"), [])

    async def test_get_messages_returns_empty_list_for_new_session(self):
        session_id = await create_session()
        self.assertEqual(await get_messages(session_id), [])
        self.assertEqual(await get_messages("nonexistent-session"), [])

    async def test_save_message_preserves_insertion_order_and_session_isolation(self):
        session_a = await create_session()
        session_b = await create_session()

        msg_a1 = {"role": "user", "content": "a1"}
        msg_b1 = {"role": "user", "content": "b1"}
        msg_a2 = {"role": "assistant", "content": "a2"}
        msg_b2 = {"role": "assistant", "content": "b2"}
        msg_a3 = {"role": "user", "content": "a3"}

        await save_message(session_a, msg_a1)
        await save_message(session_b, msg_b1)
        await save_message(session_a, msg_a2)
        await save_message(session_b, msg_b2)
        await save_message(session_a, msg_a3)

        self.assertEqual(await get_messages(session_a), [msg_a1, msg_a2, msg_a3])
        self.assertEqual(await get_messages(session_b), [msg_b1, msg_b2])

    async def test_save_messages_batch_ordering_and_empty_batch(self):
        session_id = await create_session()

        await save_messages(session_id, [])
        self.assertEqual(await get_messages(session_id), [])

        batch_1 = [
            {"role": "user", "content": "first"},
            {"role": "assistant", "content": "second"},
            {"role": "user", "content": "third"},
        ]
        single = {"role": "assistant", "content": "fourth"}
        batch_2 = [
            {"role": "user", "content": "fifth"},
            {"role": "assistant", "content": "sixth"},
        ]

        await save_messages(session_id, batch_1)
        await save_message(session_id, single)
        await save_messages(session_id, batch_2)

        self.assertEqual(
            await get_messages(session_id),
            [*batch_1, single, *batch_2],
        )

    async def test_json_round_trip_for_tool_calls_and_tool_responses(self):
        session_id = await create_session()
        tool_completion = make_tool_completion(
            [
                make_tool_call("add", {"a": 24, "b": 6}, call_id="call_add_1"),
                make_tool_call("web_search", {"query": "ESP32 café specs"}, call_id="call_ws_2"),
            ]
        )
        assistant_tool_msg = tool_completion.choices[0].message.model_dump(exclude_none=True)

        tool_add_msg = {
            "role": "tool",
            "tool_call_id": "call_add_1",
            "content": json.dumps([{"type": "text", "text": "30"}]),
        }
        tool_search_msg = {
            "role": "tool",
            "tool_call_id": "call_ws_2",
            "content": json.dumps(
                {
                    "query": "ESP32 café specs",
                    "results": [
                        {
                            "title": "ESP32 Datasheet",
                            "url": "https://example.com/esp32",
                            "cleaned_text": '<web_result source="https://example.com/esp32">240 MHz</web_result>',
                            "injection_flagged": False,
                            "stripped_patterns": [],
                        }
                    ],
                    "error": None,
                }
            ),
        }
        conversation = [
            {"role": "user", "content": "Add 24 + 6 and check ESP32 café specs 🚀"},
            assistant_tool_msg,
            tool_add_msg,
            tool_search_msg,
            {"role": "assistant", "content": "24 + 6 is 30, and ESP32 runs up to 240 MHz."},
        ]

        await save_messages(session_id, conversation)
        loaded = await get_messages(session_id)

        self.assertEqual(loaded, conversation)
        self.assertEqual(loaded[1]["tool_calls"][0]["function"]["name"], "add")
        self.assertEqual(
            json.loads(loaded[1]["tool_calls"][0]["function"]["arguments"]),
            {"a": 24, "b": 6},
        )
        self.assertEqual(json.loads(loaded[3]["content"])["error"], None)
