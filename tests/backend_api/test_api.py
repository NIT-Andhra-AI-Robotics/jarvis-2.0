import asyncio
from contextlib import redirect_stdout
import io
import json
import unittest
from unittest.mock import patch
from uuid import UUID

from fastapi.testclient import TestClient
from pydantic import ValidationError

import backend.agent.mcp_client as mcp_client_mod
from backend.database.messages import get_messages
from backend.database.sessions import session_exists
from backend.llm.client import LLMClient
from backend.main import app
from backend.schemas import MessageRequest, MessageResponse, SessionResponse
from tests.test_utils import (
    ensure_mcp_path,
    make_text_completion,
    make_tool_call,
    make_tool_completion,
    patch_async_openai,
    temp_db_path,
)

ensure_mcp_path()
import server as mcp_server  # noqa: E402


class TestSchemas(unittest.TestCase):
    def test_message_request_validates_non_empty_string(self):
        req = MessageRequest(message="hello")
        self.assertEqual(req.message, "hello")

        with self.assertRaises(ValidationError):
            MessageRequest(message="")

        with self.assertRaises(ValidationError):
            MessageRequest()

    def test_response_schemas_serialize_expected_fields(self):
        session_resp = SessionResponse(session_id="abc-123")
        msg_resp = MessageResponse(session_id="abc-123", answer="42")

        self.assertEqual(session_resp.model_dump(), {"session_id": "abc-123"})
        self.assertEqual(msg_resp.model_dump(), {"session_id": "abc-123", "answer": "42"})


class TestBackendAPI(unittest.TestCase):
    def test_lifespan_initializes_db_attaches_llm_and_closes_on_exit(self):
        with (
            temp_db_path() as db_path,
            patch_async_openai() as fake_openai,
        ):
            self.assertFalse(db_path.exists())

            with redirect_stdout(io.StringIO()):
                with TestClient(app):
                    self.assertTrue(db_path.exists())
                    self.assertIsInstance(app.state.llm, LLMClient)
                    self.assertEqual(len(fake_openai.clients), 1)
                    self.assertFalse(fake_openai.all_closed)

            self.assertTrue(fake_openai.all_closed)

    def test_create_sessions_and_multi_turn_tool_messages_end_to_end(self):
        scripted = [
            make_text_completion("Hi! Ask me anything."),
            make_tool_completion([make_tool_call("add", {"a": 17, "b": 25}, call_id="api_call_1")]),
            make_text_completion("17 + 25 is 42."),
        ]

        with (
            temp_db_path(),
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai(scripted) as fake_openai,
        ):
            with redirect_stdout(io.StringIO()):
                with TestClient(app) as client:
                    res1 = client.post("/sessions")
                    res2 = client.post("/sessions")

                    self.assertEqual(res1.status_code, 200)
                    self.assertEqual(res2.status_code, 200)
                    sid_1 = res1.json()["session_id"]
                    sid_2 = res2.json()["session_id"]
                    self.assertNotEqual(sid_1, sid_2)
                    self.assertEqual(UUID(sid_1).version, 4)
                    self.assertTrue(asyncio.run(session_exists(sid_1)))

                    msg1 = client.post(f"/sessions/{sid_1}/messages", json={"message": "Hello"})
                    self.assertEqual(msg1.status_code, 200)
                    self.assertEqual(
                        msg1.json(),
                        {"session_id": sid_1, "answer": "Hi! Ask me anything."},
                    )

                    msg2 = client.post(
                        f"/sessions/{sid_1}/messages",
                        json={"message": "Compute 17 + 25"},
                    )
                    self.assertEqual(msg2.status_code, 200)
                    self.assertEqual(
                        msg2.json(),
                        {"session_id": sid_1, "answer": "17 + 25 is 42."},
                    )

                    # Verify Turn 2 received Turn 1 history + system prompt once
                    self.assertEqual(len(fake_openai.requests), 3)
                    turn2_initial_msgs = fake_openai.requests[1].messages
                    self.assertEqual(
                        turn2_initial_msgs,
                        [
                            {"role": "system", "content": "You are Jarvis, a helpful assistant."},
                            {"role": "user", "content": "Hello"},
                            {"role": "assistant", "content": "Hi! Ask me anything."},
                            {"role": "user", "content": "Compute 17 + 25"},
                        ],
                    )

                    stored = asyncio.run(get_messages(sid_1))
                    self.assertEqual(len(stored), 6)
                    self.assertEqual(json.loads(stored[4]["content"]), {"result": 42})
                    self.assertEqual(asyncio.run(get_messages(sid_2)), [])

    def test_send_message_returns_404_for_unknown_session_and_422_for_invalid_body(self):
        with (
            temp_db_path(),
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai() as fake_openai,
        ):
            with redirect_stdout(io.StringIO()):
                with TestClient(app) as client:
                    missing = client.post(
                        "/sessions/unknown-session-id/messages",
                        json={"message": "hello"},
                    )
                    self.assertEqual(missing.status_code, 404)
                    self.assertEqual(missing.json(), {"detail": "Session not found"})

                    session_id = client.post("/sessions").json()["session_id"]

                    empty_body = client.post(
                        f"/sessions/{session_id}/messages",
                        json={"message": ""},
                    )
                    self.assertEqual(empty_body.status_code, 422)

                    missing_field = client.post(
                        f"/sessions/{session_id}/messages",
                        json={},
                    )
                    self.assertEqual(missing_field.status_code, 422)

                    self.assertEqual(fake_openai.requests, [])
                    self.assertEqual(asyncio.run(get_messages(session_id)), [])

    def test_send_message_returns_500_without_persisting_when_llm_fails(self):
        with (
            temp_db_path(),
            patch.object(mcp_client_mod, "MCP_SERVER_URL", mcp_server.mcp),
            patch_async_openai([RuntimeError("LLM unavailable")]),
        ):
            with redirect_stdout(io.StringIO()):
                with TestClient(app, raise_server_exceptions=False) as client:
                    session_id = client.post("/sessions").json()["session_id"]

                    response = client.post(
                        f"/sessions/{session_id}/messages",
                        json={"message": "Will fail"},
                    )
                    self.assertEqual(response.status_code, 500)
                    self.assertEqual(asyncio.run(get_messages(session_id)), [])
