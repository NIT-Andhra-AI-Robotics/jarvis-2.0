import io
import unittest
from contextlib import redirect_stdout

from backend.database.connection import get_connection, init_db
from backend.database.messages import get_messages, save_message
from backend.database.sessions import create_session, session_exists
from tests.test_utils import temp_db


class TestDatabaseConnection(unittest.IsolatedAsyncioTestCase):
    async def test_init_db_creates_schema_foreign_key_and_index(self):
        async with temp_db(initialize=False) as db_path:
            self.assertFalse(db_path.exists())

            stdout = io.StringIO()
            with redirect_stdout(stdout):
                await init_db()

            self.assertTrue(db_path.exists())
            self.assertIn("Database initialized", stdout.getvalue())

            conn = await get_connection()
            try:
                cursor = await conn.execute(
                    "SELECT type, name, tbl_name FROM sqlite_master WHERE type IN ('table', 'index')"
                )
                objects = {(row[0], row[1], row[2]) for row in await cursor.fetchall()}
                self.assertIn(("table", "sessions", "sessions"), objects)
                self.assertIn(("table", "messages", "messages"), objects)
                self.assertIn(("index", "idx_messages_session", "messages"), objects)

                cursor = await conn.execute("PRAGMA table_info(sessions)")
                session_cols = {row[1]: (row[2], row[3], row[5]) for row in await cursor.fetchall()}
                self.assertEqual(set(session_cols), {"id", "created_at"})
                self.assertEqual(session_cols["id"], ("TEXT", 0, 1))

                cursor = await conn.execute("PRAGMA table_info(messages)")
                message_cols = {row[1]: (row[2], row[3], row[5]) for row in await cursor.fetchall()}
                self.assertEqual(set(message_cols), {"id", "session_id", "message", "created_at"})
                self.assertEqual(message_cols["id"], ("INTEGER", 0, 1))
                self.assertEqual(message_cols["session_id"], ("TEXT", 1, 0))
                self.assertEqual(message_cols["message"], ("TEXT", 1, 0))

                cursor = await conn.execute("PRAGMA foreign_key_list(messages)")
                fks = await cursor.fetchall()
                self.assertEqual(len(fks), 1)
                self.assertEqual((fks[0][2], fks[0][3], fks[0][4]), ("sessions", "session_id", "id"))

                cursor = await conn.execute("PRAGMA index_info(idx_messages_session)")
                index_cols = [row[2] for row in await cursor.fetchall()]
                self.assertEqual(index_cols, ["session_id", "id"])
            finally:
                await conn.close()

    async def test_init_db_is_idempotent_and_preserves_existing_rows(self):
        async with temp_db() as _:
            session_id = await create_session()
            payload = {"role": "user", "content": "persist across re-init"}
            await save_message(session_id, payload)

            with redirect_stdout(io.StringIO()):
                await init_db()
                await init_db()

            self.assertTrue(await session_exists(session_id))
            self.assertEqual(await get_messages(session_id), [payload])

    async def test_get_connection_enables_foreign_keys_pragma(self):
        async with temp_db():
            conn = await get_connection()
            try:
                cursor = await conn.execute("PRAGMA foreign_keys")
                row = await cursor.fetchone()
                self.assertIsNotNone(row)
                self.assertEqual(row[0], 1)
            finally:
                await conn.close()
