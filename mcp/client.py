import argparse
import asyncio

async def main(endpoint: str, query: str):
    from fastmcp import Client

    async with Client(endpoint) as client:
        names = {tool.name for tool in await client.list_tools()}
        assert {"add", "run_code", "web_search"} <= names
        addition = await client.call_tool("add", {"a": 24, "b": 6})
        assert addition.data == 30

        sandbox = await client.call_tool(
            "run_code",
            {"language": "python", "code": "print(24 + 6)", "timeout_seconds": 5, "memory_mb": 128},
        )
        sandbox_data = sandbox.structured_content
        if sandbox_data is None:
            sandbox_data = getattr(sandbox.data, "root", sandbox.data)
        assert isinstance(sandbox_data, dict), "Missing structured sandbox response"
        if sandbox_data.get("error") != "sandbox_unavailable":
            assert sandbox_data["exit_code"] == 0, f"Sandbox run failed: {sandbox_data}"
            assert sandbox_data["stdout"].strip() == "30", f"Unexpected sandbox stdout: {sandbox_data}"

        search = await client.call_tool("web_search", {"query": query})
        data = search.structured_content
        if data is None:
            data = getattr(search.data, "root", search.data)
        assert isinstance(data, dict), "Missing structured search response"
        assert set(data) == {"query", "results", "error"}, "Invalid search response schema"
        assert data["query"] == query.strip(), "Search response query mismatch"
        assert data["error"] is None, "Search returned an error"
        results = data["results"]
        assert isinstance(results, list), "Invalid search results"
        assert any(isinstance(item, dict) and item.get("cleaned_text") for item in results), "No usable search text"
    print("MCP smoke passed: add and web_search")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--endpoint", default="http://127.0.0.1:8000/mcp")
    cli.add_argument("--query", default="ESP32 datasheet")
    args = cli.parse_args()
    asyncio.run(main(args.endpoint, args.query))
