from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import json
import logging
import os
from pathlib import Path

from backend.database.connection import init_db
from backend.database.sessions import create_session, session_exists

from backend.llm.client import LLMClient
from backend.agent.mcp_client import MCPClient
from backend.agent.engine import AgentEngine

from backend.chat import chat
from backend.schemas import (
    MessageRequest,
    MessageResponse,
    SandboxLimitsResponse,
    SandboxLogsResponse,
    SandboxRunRequest,
    SandboxRunResponse,
    SessionResponse,
)

logger = logging.getLogger(__name__)
_DEFAULT_SANDBOX_LOG_PATH = Path(__file__).resolve().parents[1] / "mcp" / "safety logs" / "sandbox.jsonl"



@asynccontextmanager
async def lifespan(app):
    await init_db()

    llm = LLMClient()
    app.state.llm = llm

    try:
        yield
    finally:
        await llm.close()


app = FastAPI(lifespan=lifespan)

_cors_origins = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "*").split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials="*" not in _cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post("/sessions", response_model=SessionResponse)
async def new_session():
    session_id = await create_session()

    return {"session_id": session_id}


@app.post("/sessions/{session_id}/messages",response_model=MessageResponse)
async def send_message(session_id: str,body: MessageRequest,request: Request):

    if not await session_exists(session_id):
        raise HTTPException(status_code=404,detail="Session not found")

    llm = request.app.state.llm
    mcp = MCPClient()

    agent = AgentEngine(llm, mcp)

    try:
        answer = await chat(agent, session_id, body.message)
    except Exception as exc:
        logger.exception("Error processing message for session %s", session_id)
        raise HTTPException(status_code=500, detail=f"{type(exc).__name__}: {exc}") from exc

    return {"session_id": session_id,"answer": answer}


@app.post("/sandbox/run", response_model=SandboxRunResponse)
async def run_sandbox_code(body: SandboxRunRequest):
    mcp = MCPClient()
    try:
        result = await mcp.execute_tool("run_code", body.model_dump())
    except Exception as exc:
        logger.exception("Error calling MCP run_code")
        raise HTTPException(
            status_code=502,
            detail=f"Sandbox MCP error: {type(exc).__name__}: {exc}",
        ) from exc

    data = result.structured_content
    if data is None and result.content:
        try:
            first_text = getattr(result.content[0], "text", None)
            if isinstance(first_text, str):
                data = json.loads(first_text)
        except (ValueError, IndexError):
            data = None

    if not isinstance(data, dict):
        raise HTTPException(status_code=502, detail="Sandbox MCP returned no structured result")

    return data


@app.get("/sandbox/limits", response_model=SandboxLimitsResponse)
async def get_sandbox_limits():
    available = False
    props: dict = {}
    try:
        tools = await MCPClient().get_tools()
        for tool in tools:
            fn = tool.get("function", {})
            if fn.get("name") == "run_code":
                available = True
                props = fn.get("parameters", {}).get("properties", {})
                break
    except Exception:
        available = False

    timeout_prop = props.get("timeout_seconds", {})
    cpu_prop = props.get("cpu_seconds", {})
    mem_prop = props.get("memory_mb", {})
    code_prop = props.get("code", {})

    return {
        "available": available,
        "languages": ["python", "cpp", "c"],
        "timeout_seconds": {
            "min": timeout_prop.get("minimum", 1),
            "default": timeout_prop.get("default", 5),
            "max": timeout_prop.get("maximum", 30),
        },
        "cpu_seconds": {
            "min": cpu_prop.get("minimum", 0),
            "default": cpu_prop.get("default", 0),
            "max": cpu_prop.get("maximum", 30),
        },
        "memory_mb": {
            "min": mem_prop.get("minimum", 16),
            "default": mem_prop.get("default", 128),
            "max": mem_prop.get("maximum", 1024),
        },
        "max_code_bytes": code_prop.get("maxLength", 65536),
    }


@app.get("/sandbox/logs", response_model=SandboxLogsResponse)
async def get_sandbox_logs(limit: int = Query(default=50, ge=1, le=200)):
    log_target = os.getenv("SANDBOX_LOG_FILE", "").strip()
    log_path = Path(log_target) if log_target else _DEFAULT_SANDBOX_LOG_PATH
    if not log_path.is_file():
        return {"logs": []}

    lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
    entries = []
    for line in reversed(lines):
        if not line.strip():
            continue
        try:
            entries.append(json.loads(line))
        except json.JSONDecodeError:
            continue
        if len(entries) >= limit:
            break
    return {"logs": entries}