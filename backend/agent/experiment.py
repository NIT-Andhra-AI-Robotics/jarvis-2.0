import asyncio
from backend.llm.client import LLMClient
from backend.agent.mcp_client import MCPClient
from backend.agent.engine import AgentEngine


async def main():
    llm = LLMClient()
    mcp = MCPClient()
    agent = AgentEngine(llm, mcp)

    messages = [
        {
            "role": "system",
            "content": "You are Jarvis, a helpful assistant."
        }
    ]

    try:
        while True:
            query = input("You: ")

            if query == "exit":
                break

            messages.append({
                "role": "user",
                "content": query
            })

            answer, messages = await agent.run(messages)

            print("Jarvis:", answer)

    finally:
        await llm.close()


asyncio.run(main())