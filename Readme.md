# JARVIS 2.0

JARVIS is a club project that connects Large Language Models (LLMs) to external tools through MCP (Model Context Protocol). It provides a modular Python backend with agent orchestration, tool execution, session-based conversation history and REST API endpoints.

## Features

- FastMCP server using Streamable HTTP.
- Modular tool registration and dynamic tool discovery.
- Arithmetic, web search and webpage content retrieval tools.
- OpenAI-compatible LLM integration.
- Custom agent engine supporting multi-round tool execution.
- SQLite database with automatic initialization.
- Session-specific conversation history.
- FastAPI backend with request and response validation.
- REST API endpoints for frontend integration.
- Configurable LLM models and MCP server connections.

## Project Structure

```text
jarvis-2.0/
├── backend/
│   ├── agent/
│   │   ├── engine.py
│   │   └── mcp_client.py
│   ├── llm/
│   │   └── client.py
│   ├── database/
│   │   ├── connection.py
│   │   ├── sessions.py
│   │   └── messages.py
│   ├── chat.py
│   ├── config.py
│   ├── schemas.py
│   └── main.py
├── mcp/
│   ├── server.py
│   └── tools/
├── requirements.txt
└── README.md
```

## Setup

### 1. Clone the repository

```bash
git clone https://github.com/renganathc/jarvis-2.0.git
cd jarvis-2.0
```

### 2. Set up Python

Use Python 3.12 or a compatible version.

Create a virtual environment:

```bash
python -m venv virenv
```

Activate the virtual environment.

**Windows CMD:**

```cmd
virenv\Scripts\activate
```

**Windows PowerShell:**

```powershell
.\virenv\Scripts\Activate.ps1
```

**Linux / macOS:**

```bash
source virenv/bin/activate
```

Install the project dependencies:

```bash
python -m pip install -r requirements.txt
```

### 3. Install Ollama

Download Ollama from [https://ollama.com/download](https://ollama.com/download).

Download a model that supports tool calling. For example:

```bash
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

Verify the installed models:

```bash
ollama list
```

Other compatible models can also be used.

### 4. Configure the backend

Open `backend/config.py`:

```python
from pathlib import Path

LLM_BASE_URL = "http://localhost:11434/v1"
MCP_SERVER_URL = "http://127.0.0.1:8000/mcp"
MODEL = "qwen3:4b-instruct-2507-q4_K_M"

DB_PATH = Path(__file__).resolve().parent / "database" / "jarvis.db"
```

Update `MODEL` according to your installed model.

The LLM and MCP server URLs can be modified to connect to different compatible servers without changing the underlying agent implementation.

### 5. Database

JARVIS uses SQLite to store sessions and conversation messages.

No separate database installation, credentials or manual table creation is required. The database file and required tables are automatically created when the backend starts.

Each local installation maintains its own database.

## Running JARVIS

Open separate terminals from the repository root and activate the Python virtual environment where required.

### Terminal 1 — Start Ollama

If Ollama is not already running:

```bash
ollama serve
```

### Terminal 2 — Start the MCP Server

```bash
python mcp/server.py
```

The MCP server is available at:

```text
http://127.0.0.1:8000/mcp
```

### Terminal 3 — Start the FastAPI Backend

```bash
python -m uvicorn backend.main:app --reload --port 8001
```

The backend is available at:

```text
http://127.0.0.1:8001
```

Interactive API documentation:

```text
http://127.0.0.1:8001/docs
```

The interactive documentation allows developers to explore and test the API endpoints directly.

For web search provider setup, refer to [mcp/README.md](mcp/README.md).

## API Endpoints

### Create a Session

**POST /sessions**

Creates a new conversation session and returns a unique session identifier.

Example response:

```json
{
    "session_id": "11345a7d-7b76-4773-9dbe-8ed5f377e95d"
}
```

### Send a Message

**POST /sessions/{session_id}/messages**

Processes a user message within an existing conversation session.

Use the session ID returned by the session creation endpoint.

Example request:

```json
{
    "message": "Search the web and explain the key specifications of the ESP32."
}
```

Example response (illustrative):

```json
{
    "session_id": "11345a7d-7b76-4773-9dbe-8ed5f377e95d",
    "answer": "The ESP32 series features Wi-Fi and Bluetooth connectivity, GPIO interfaces, hardware security capabilities and low-power operating modes. The original dual-core ESP32 supports clock speeds of up to 240 MHz. Source: https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf"
}
```

The backend automatically retrieves previous conversation messages using the session ID. Clients do not need to send the complete conversation history with every request.

Each new session starts with fresh conversation context.

## Architecture

```text
                  Frontend / API Client
                           |
                       FastAPI
                           |
                      Chat Service
                      /          \
                 SQLite       Agent Engine
                              /          \
                       LLM Client     MCP Client
                            |              |
                         Ollama       FastMCP Server
                                           |
                                    Registered Tools
```

## How It Works

1. The backend receives a user message associated with a session.
2. Previous conversation messages are retrieved from SQLite.
3. The current user message is appended to the conversation.
4. The agent dynamically discovers available MCP tools.
5. The conversation and tool definitions are passed to the LLM.
6. If the LLM requests tools, the agent executes them through the MCP server.
7. Tool results are returned to the LLM for further reasoning and response generation.
8. The execution loop continues until the model generates a final response or reaches the maximum execution rounds.
9. Newly generated messages are stored in SQLite.
10. The final response is returned through the API.

The agent engine, LLM client, database and MCP tools are maintained as independent modules, allowing individual components to be extended or replaced.

## Technology Stack

| Component | Technology |
|---|---|
| Programming Language | Python |
| Backend Framework | FastAPI |
| Data Validation | Pydantic |
| Agent Orchestration | Custom Python Agent Engine |
| Tool Integration | FastMCP |
| LLM Integration | OpenAI-compatible API |
| Local Inference | Ollama |
| Database | SQLite |
| Async Database Driver | aiosqlite |
| API Server | Uvicorn |

## Future Enhancements

- Remote model inference using vLLM.
- Retrieval-Augmented Generation (RAG).
- Persistent memory and personalized interactions.
- Real-time response streaming.
- Additional MCP tools and integrations.

The modular architecture allows these capabilities to be introduced independently as the project evolves.