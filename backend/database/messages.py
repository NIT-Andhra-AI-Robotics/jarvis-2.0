import json
from backend.database.connection import get_connection


async def save_message(session_id, message):
    connection = await get_connection()

    try:
        await connection.execute(
            "INSERT INTO messages (session_id, message) VALUES (?, ?)",
            (session_id, json.dumps(message))
        )

        await connection.commit()

    finally:
        await connection.close()


async def get_messages(session_id):
    connection = await get_connection()

    try:
        cursor = await connection.execute(
            """
            SELECT message FROM messages
            WHERE session_id = ?
            ORDER BY id
            """,
            (session_id,)
        )

        rows = await cursor.fetchall()

        return [json.loads(row[0]) for row in rows]

    finally:
        await connection.close()



async def save_messages(session_id, messages):
    connection = await get_connection()

    try:
        data = []
        for msg in messages:
            record = (session_id, json.dumps(msg))
            data.append(record)

        await connection.executemany(
            "INSERT INTO messages (session_id, message) VALUES (?, ?)",
            data
        )

        await connection.commit()

    finally:
        await connection.close()