import unittest
from uuid import UUID, uuid4

from backend.database.connection import get_connection
from backend.database.sessions import create_session, session_exists
from tests.test_utils import temp_db


class TestSessionsRepository(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db_path = await self.enterAsyncContext(temp_db())

    async def test_create_session_produces_unique_uuid4_and_persists_row(self):
        session_ids = [await create_session() for _ in range(5)]

        self.assertEqual(len(set(session_ids)), 5)
        for session_id in session_ids:
            parsed = UUID(session_id)
            self.assertEqual(str(parsed), session_id)
            self.assertEqual(parsed.version, 4)
            self.assertTrue(await session_exists(session_id))

        conn = await get_connection()
        try:
            cursor = await conn.execute("SELECT id, created_at FROM sessions")
            rows = await cursor.fetchall()
            self.assertEqual({row[0] for row in rows}, set(session_ids))
            self.assertTrue(all(row[1] is not None for row in rows))
        finally:
            await conn.close()

    async def test_session_exists_returns_false_for_missing_or_mismatched_ids(self):
        created = await create_session()

        self.assertTrue(await session_exists(created))
        self.assertFalse(await session_exists("missing-session-id"))
        self.assertFalse(await session_exists(str(uuid4())))
        self.assertFalse(await session_exists(""))
        self.assertFalse(await session_exists(created.upper()))
