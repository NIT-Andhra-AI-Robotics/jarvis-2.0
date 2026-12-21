from fastmcp import Client
from backend.config import MCP_SERVER_URL


class MCPClient:

    def __init__(self):
        self.client = Client(MCP_SERVER_URL, timeout=60)

    async def get_tools(self):
        async with self.client:
            tools = await self.client.list_tools()
        tool_description = []

        for tool in tools:
            tool_description.append({
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description or "",
                    "parameters": tool.input_schema  }})
        return tool_description

    async def execute_tool(self, name, arguments):
        async with self.client:
            result = await self.client.call_tool(name, arguments)

        return result

if __name__ == "__main__":
    import asyncio 
    
    async def main():
        tools = await MCPClient().get_tools()
        print(tools)
    asyncio.run(main())