# app/api.py
import asyncio
import json
from uuid import UUID
from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app._realtime.broadcast import subscribe, unsubscribe
from app._workers.t4ai_runner import cancel, spawn
from app.db.repo._t4ai_repo_store import TERMINAL, create_run, fetch_events, get_run

rouSSE = APIRouter()


class RunCreate(BaseModel):
    query: str
    idempotency_key: str | None = None
    on_disconnect: str = "continue"


def _sse(event: str, data: dict, seq: int) -> str:
    return (f"id: {seq}\nevent: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n")


@rouSSE.post("/runs")
async def create(body: RunCreate):
    run_id, created = await create_run(
        body.query, body.idempotency_key, body.on_disconnect
    )
    if created:
        spawn(run_id, body.query)
    return {"run_id": run_id, "created": created}


@rouSSE.get("/runs/{run_id}/events")
async def events(
    run_id: UUID,
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
):
    run = await get_run(run_id)
    if not run:
        raise HTTPException(404, "run not found")
    after = int(last_event_id) if last_event_id else 0

    # 先订阅再 replay，避免 replay 与 live 之间丢事件
    q = subscribe(run_id)

    async def stream():
        nonlocal after
        try:
            # 1) replay 历史
            for ev in await fetch_events(run_id, after):
                if ev["seq"] <= after:
                    continue
                after = ev["seq"]
                yield _sse(ev["event"], ev["data"], ev["seq"])
            # 2) 已终态直接结束
            r = await get_run(run_id)
            if r and r["status"] in TERMINAL:
                return
            # 3) live
            while True:
                ev = await q.get()
                if ev["seq"] <= after:
                    continue
                after = ev["seq"]
                yield _sse(ev["event"], ev["data"], ev["seq"])
                if ev["event"] in ("done", "error"):
                    return
        except asyncio.CancelledError:
            # 客户端断开：仅退订，run 继续（on_disconnect=cancel 时再 cancel）
            raise
        finally:
            unsubscribe(run_id, q)
            if run["on_disconnect"] == "cancel":
                cancel(run_id)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@rouSSE.delete("/runs/{run_id}")
async def cancel_run(run_id: UUID):
    cancel(run_id)
    return {"ok": True}
