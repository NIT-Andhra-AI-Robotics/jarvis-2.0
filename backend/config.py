LLM_BASE_URL = "http://localhost:11434/v1"
MCP_SERVER_URL = "http://127.0.0.1:8000/mcp"
MODEL = "qwen3:4b-instruct-2507-q4_K_M"


from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "database" / "jarvis.db"