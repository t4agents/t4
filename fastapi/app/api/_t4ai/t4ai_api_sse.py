# app/api.py
from uuid import UUID
from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.db.repo.t4ai_repo_store import TERMINAL, create_run, fetch_events, get_run

from app._realtime.broadcast import subscribe, unsubscribe
from app._workers.t4ai_runner import cancel, spawn
from app._events.emitter import sse_frame
from app._events.emitter import make_event, RunEventType
from app._events.generated.run_event_v1 import RunEventV1

rouSSE = APIRouter()


class RunCreate(BaseModel):
    query: str
    idempotency_key: str | None = None
    on_disconnect: str = "continue"


import uuid

@rouSSE.post("/runs")
async def create(body: RunCreate):
    thread_id = f"thr_{uuid.uuid4().hex}"          # ① 先生成 thread_id
    run_id, created = await create_run(
        body.query, body.idempotency_key, body.on_disconnect,
        thread_id=thread_id,                        # ② 存进 runs 表
    )
    if created:
        spawn(run_id, thread_id, body.query)        # ③ 传给后台 task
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
            # replay：DB 出来的是 dict，要重建成 RunEventV1 才能统一走 sse_frame
            for row in await fetch_events(run_id, after):
                if row["seq"] <= after: continue
                ev = RunEventV1.model_validate({
                    "schema_version": 1,
                    "event_id": row["event_id"],
                    "sequence": row["seq"],
                    "run_id": f"run_{row['run_id']}",
                    "thread_id": row["thread_id"],       # 从 runs 表 join 或冗余
                    "type": row["event"],
                    "timestamp": row["timestamp"].isoformat(),
                    "data": row["data"],
                })
                after = ev.sequence
                yield sse_frame(ev)

            # 2) 已终态直接结束
            r = await get_run(run_id)
            if r and r["status"] in TERMINAL:return
            
            # 3) live
            while True:
                ev:RunEventV1 = await q.get()
                if ev.sequence <= after:                    continue
                after = ev.sequence
                yield sse_frame(ev)
                if ev.type in (RunEventType.RUN_COMPLETED, RunEventType.RUN_FAILED, RunEventType.RUN_CANCELLED): return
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
