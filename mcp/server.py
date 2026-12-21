import os

from fastmcp import FastMCP

from rag.api import register as register_knowledge_base
from tools.documents import ask_documents, search_documents
from tools.math_tools import add
from tools.sandbox_tools import run_code
from tools.web_search import web_search


mcp = FastMCP("Jarvis")
mcp.tool(add)
mcp.tool(run_code)
mcp.tool(web_search)
mcp.tool(search_documents)
mcp.tool(ask_documents)
register_knowledge_base(mcp)


if __name__ == "__main__":
    mcp.run(
        transport="streamable-http",
        host=os.getenv("MCP_HOST", "127.0.0.1"),
        port=int(os.getenv("MCP_PORT", "8000")),
    )
