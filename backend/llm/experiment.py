import asyncio
import json
from backend.agent.mcp_client import MCPClient


async def main():
    mcp = MCPClient()

    tools = await mcp.get_tools()

    print(json.dumps(tools, indent=2))

    result = await mcp.execute_tool( "add", {"a": 25, "b": 35})

    print(result.data)


asyncio.run(main())