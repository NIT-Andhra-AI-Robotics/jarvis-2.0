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
        raw_args = call.function.arguments

        try:
            if isinstance(raw_args, dict):
                arguments = raw_args
            elif isinstance(raw_args, str) and raw_args.strip():
                arguments = json.loads(raw_args)
            else:
                arguments = {}

            result = await self.mcp.execute_tool(name, arguments)
            data = result.structured_content
            if data is None:
                data = [
                    item.model_dump(mode="json")
                    for item in result.content
                ]
        except Exception as exc:
            data = {"error": str(exc)}

        return self.format_tool_result(call.id, data)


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
            