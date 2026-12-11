# app/runner.py
import asyncio
import logging
from uuid import UUID

from app.db.repo._t4ai_repo_store import append_event, set_status
from app._realtime.broadcast import publish

_log = logging.getLogger("runner")
_tasks: dict[UUID, asyncio.Task] = {}

async def fake_agent(query: str):
    """占位：真实项目换成你的 agent 流。"""
    for node in ("plan", "retrieve", "compose"):
        await asyncio.sleep(0.5)
        yield "progress", {"node": node}
    yield "result", {"route": "default", "answer": f"echo: {query}"}

async def _execute(run_id: UUID, query: str) -> None:
    try:
        await set_status(run_id, "running")
        async for kind, payload in fake_agent(query):
            seq = await append_event(run_id, kind, payload)
            publish(run_id, {"seq": seq, "event": kind, "data": payload})
            if kind == "result":
                await set_status(run_id, "completed", result=payload)
        seq = await append_event(run_id, "done", {})
        publish(run_id, {"seq": seq, "event": "done", "data": {}})
    except asyncio.CancelledError:
        await set_status(run_id, "cancelled")
        seq = await append_event(run_id, "error", {"message": "cancelled"})
        publish(run_id, {"seq": seq, "event": "error", "data": {"message": "cancelled"}})
        raise
    except Exception as e:
        _log.exception("run %s failed", run_id)
        await set_status(run_id, "failed", error=str(e))
        seq = await append_event(run_id, "error", {"message": str(e)})
        publish(run_id, {"seq": seq, "event": "error", "data": {"message": str(e)}})
    finally:
        _tasks.pop(run_id, None)

def spawn(run_id: UUID, query: str) -> asyncio.Task:
    if run_id in _tasks and not _tasks[run_id].done():
        return _tasks[run_id]
    t = asyncio.create_task(_execute(run_id, query), name=f"run-{run_id}")
    _tasks[run_id] = t
    return t

def cancel(run_id: UUID) -> None:
    t = _tasks.get(run_id)
    if t and not t.done():
        t.cancel()