import asyncio

from backend.database.connection import init_db
from backend.database.sessions import create_session
from backend.llm.client import LLMClient
from backend.agent.mcp_client import MCPClient
from backend.agent.engine import AgentEngine
from backend.chat import chat


async def main():
    await init_db()

    llm = LLMClient()
    mcp = MCPClient()
    agent = AgentEngine(llm, mcp)

    session_id = await create_session()

    print("Session:", session_id)

    try:
        while True:
            query = input("You: ")

            if query == "exit":
                break

            answer = await chat(agent, session_id, query)

            print("Jarvis:", answer)

    finally:
        await llm.close()


asyncio.run(main())