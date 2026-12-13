import json


class AgentEngine:

    def __init__(self, llm, mcp, max_rounds=5):
        self.llm = llm
        self.mcp = mcp
        self.max_rounds = max_rounds

    def format_tool_result(self, call_id, data):
        return {
            "role": "tool",
            "tool_call_id": call_id,
            "content": json.dumps(data)
        }
    
    async def execute_tool(self, call):
        name = call.function.name
        arguments = json.loads(call.function.arguments)

        result = await self.mcp.execute_tool(name, arguments)

        

        data = result.structured_content

        if data is None:
            data = [
                item.model_dump(mode="json")
                for item in result.content
            ]

     

        tool_message = self.format_tool_result(call.id, data)


        return tool_message


    async def run(self, messages):
        messages = list(messages)
        tools = await self.mcp.get_tools()

        for _ in range(self.max_rounds):

            response = await self.llm.generate(messages, tools)
            

            messages.append(
                response.model_dump(exclude_none=True)
            )

            if not response.tool_calls:
                return response.content , messages 
            

            for call in response.tool_calls:
                tool_message = await self.execute_tool(call)
                messages.append(tool_message)

        raise RuntimeError("Maximum rounds reached")
            