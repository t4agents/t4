# POST /runs → create_run(存 runs 表) → spawn(后台 task) → run_request(agent.astream) → 流式事件
# app/runner.py
import asyncio
import logging
from uuid import UUID

from app.db.repo.t4ai_repo_store import append_event, set_status
from app._realtime.broadcast import publish
from app._events.emitter import make_event, sse_frame
from app._events.generated.run_event_v1 import RunEventType

_log = logging.getLogger("runner")
_tasks: dict[UUID, asyncio.Task] = {}


_KIND_MAP = {
    "accepted":    RunEventType.RUN_CREATED,
    "route":       RunEventType.PLANNER_COMPLETED,
    "progress":    RunEventType.PLANNER_STARTED,
    "tool_call":   RunEventType.TOOL_STARTED,
    "tool_result": RunEventType.TOOL_COMPLETED,
    "result":      RunEventType.MESSAGE_COMPLETED,
    "done":        RunEventType.RUN_COMPLETED,
    "error":       RunEventType.RUN_FAILED,
}


async def _emit(run_id, thread_id, ev_type, data, claims=None):
    ev = make_event(run_id=run_id, thread_id=thread_id, sequence=1, type=ev_type, data=data)
    seq = await append_event(run_id, ev, claims=claims)
    ev = ev.model_copy(update={"sequence": seq})     # ← 回填真实 seq
    publish(run_id, ev)



async def fake_agent(query: str):
    """占位：真实项目换成你的 agent 流。"""
    for node in ("plan", "retrieve", "compose"):
        await asyncio.sleep(0.5)
        yield "progress", {"node": node}
    yield "result", {"route": "default", "answer": f"echo: {query}"}


async def _execute(run_id: UUID, thread_id: str, query: str) -> None:
    try:
        await set_status(run_id, "running")
        await _emit(run_id, thread_id, RunEventType.RUN_STARTED, {})

        async for kind, payload in fake_agent(query):
            ev_type = _KIND_MAP.get(kind)
            if ev_type is None:
                _log.warning("unknown agent kind=%s dropped", kind)
                continue
            await _emit(run_id, thread_id, ev_type, payload or {})

            if kind == "result":
                await set_status(run_id, "completed", result=payload)

        await _emit(run_id, thread_id, RunEventType.RUN_COMPLETED, {})

    except asyncio.CancelledError:
        await set_status(run_id, "cancelled")
        await _emit(run_id, thread_id, RunEventType.RUN_CANCELLED, {})
        raise

    except Exception as e:
        _log.exception("run %s failed", run_id)
        await set_status(run_id, "failed", error=str(e))
        await _emit(run_id, thread_id, RunEventType.RUN_FAILED, {"message": str(e)})

    finally:
        _tasks.pop(run_id, None)


def spawn(run_id: UUID, thread_id: str, query: str) -> asyncio.Task:
    if run_id in _tasks and not _tasks[run_id].done():
        return _tasks[run_id]
    t = asyncio.create_task(_execute(run_id, thread_id, query), name=f"run-{run_id}")
    _tasks[run_id] = t
    return t


def cancel(run_id: UUID) -> None:
    t = _tasks.get(run_id)
    if t and not t.done():
        t.cancel()