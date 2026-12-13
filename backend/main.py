from fastapi import FastAPI, Request, HTTPException
from contextlib import asynccontextmanager

from backend.database.connection import init_db
from backend.database.sessions import create_session, session_exists

from backend.llm.client import LLMClient
from backend.agent.mcp_client import MCPClient
from backend.agent.engine import AgentEngine

from backend.chat import chat
from backend.schemas import (MessageRequest,SessionResponse,MessageResponse)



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

    answer = await chat(agent, session_id, body.message)

    return {"session_id": session_id,"answer": answer}