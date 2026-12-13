from backend.database.messages import get_messages, save_messages
from backend.database.sessions import session_exists


async def chat(agent, session_id, query):

    if not await session_exists(session_id):
        raise ValueError("Invalid session")

    history = await get_messages(session_id)

    messages = []

    system_message = {
        "role": "system",
        "content": "You are Jarvis, a helpful assistant."
    }

    messages.append(system_message)

    for msg in history:
        messages.append(msg)

    user_message = {
        "role": "user",
        "content": query
    }

    messages.append(user_message)

    previous_length = len(messages)

    answer, updated_messages = await agent.run(messages)

    new_messages = []

    new_messages.append(user_message)

    for i in range(previous_length, len(updated_messages)):
        new_messages.append(updated_messages[i])

    await save_messages(session_id, new_messages)

    return answer