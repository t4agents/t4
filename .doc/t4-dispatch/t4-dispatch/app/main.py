import json
import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.responses import JSONResponse, StreamingResponse
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from .agent.dispatcher import build_agent
from .auth import User, current_user
from .db import create_request, finish_request
from .runner import run_request
from .schemas import CreateRequest


@asynccontextmanager
async def lifespan(app: FastAPI):
    # autocommit + prepare_threshold=0 are required by the LangGraph Postgres checkpointer.
    async with AsyncConnectionPool(
        os.environ["DATABASE_URL"], open=False,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
    ) as pool:
        saver = AsyncPostgresSaver(pool)
        await saver.setup()
        app.state.pool = pool
        app.state.agent = build_agent(os.getenv("DISPATCH_MODEL", "anthropic:claude-sonnet-4-5"), saver)
        yield


app = FastAPI(lifespan=lifespan)


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.post("/api/requests")
async def post_request(body: CreateRequest, user: User = Depends(current_user)):
    """Persist the envelope, dispatch via the agent, stream progress as SSE."""
    pool, agent = app.state.pool, app.state.agent
    rid = await create_request(pool, user.id, body.query, body.conversation_id)

    async def stream():
        yield _sse("accepted", {"request_id": rid})
        try:
            async for item in run_request(agent, request_id=rid, user_id=user.id,
                                          scopes=user.scopes, query=body.query):
                if item["event"] == "progress":
                    yield _sse("progress", {"node": item["node"]})
                else:
                    res = item["result"]
                    await finish_request(pool, rid, "completed", res["route"], res)
                    yield _sse("result", res)
        except Exception as e:  # noqa: BLE001 - surface to client, record failure
            await finish_request(pool, rid, "failed", None, {"error": str(e)})
            yield _sse("error", {"request_id": rid, "message": "dispatch failed"})

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.get("/healthz")
async def healthz():
    return JSONResponse({"ok": True})
