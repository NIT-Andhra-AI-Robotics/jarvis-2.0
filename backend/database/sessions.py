from uuid import uuid4
from backend.database.connection import get_connection


async def create_session():
    session_id = str(uuid4())

    connection = await get_connection()

    try:
        await connection.execute(
            "INSERT INTO sessions (id) VALUES (?)",
            (session_id,)
        )

        await connection.commit()

        return session_id

    finally:
        await connection.close()


async def session_exists(session_id):
    conn = await get_connection()

    try:
        cursor = await conn.execute(
            "SELECT id FROM sessions WHERE id = ?",
            (session_id,)
        )

        row = await cursor.fetchone()

        return row is not None

    finally:
        await conn.close()

