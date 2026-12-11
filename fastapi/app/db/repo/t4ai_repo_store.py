# app/store.py
from uuid import UUID
from datetime import datetime, timezone

from sqlalchemy import func, select

from app.db.conn.t4ai_conn_session import SessionLocal
from app.db.models.t4ai.t4ai_runs import Run, RunEvent
from app._events.generated.run_event_v1 import RunEventV1


TERMINAL = {"completed", "failed", "cancelled"}


async def create_run(
    query: str,
    idempotency_key: str | None,
    on_disconnect: str,
    *,
    thread_id: str,
    claims=None,
) -> tuple[UUID, bool]:
    async with SessionLocal() as s:
        if idempotency_key:
            row = await s.scalar(select(Run).where(Run.idempotency_key == idempotency_key))
            if row:
                return row.id, False
        run = Run(
            query=query,
            idempotency_key=idempotency_key,
            on_disconnect=on_disconnect,
            thread_id=thread_id,
        )
        s.add(run)
        await s.commit()
        return run.id, True


async def set_status(
    run_id: UUID,
    status: str,
    *,
    result: dict | None = None,
    error: str | None = None,
    claims=None,
) -> None:
    async with SessionLocal() as s:
        run = await s.get(Run, run_id)
        if not run:
            return
        run.status = status
        if status == "running" and run.started_at is None:
            run.started_at = datetime.now(timezone.utc)       # ① 不再用 func.now()
        if status in TERMINAL:
            run.finished_at = datetime.now(timezone.utc)      # ①
        if result is not None:
            run.result = result
        if error is not None:
            run.error = error
        await s.commit()


async def append_event(run_id: UUID, ev: RunEventV1, *, claims=None) -> int:   # ② 返回 int
    """ev.sequence 由这里分配（忽略 ev.sequence 入参，用 DB 的 MAX+1）。"""
    async with SessionLocal() as s:
        async with s.begin():
            await s.execute(select(Run.id).where(Run.id == run_id).with_for_update())
            next_seq = await s.scalar(
                select(func.coalesce(func.max(RunEvent.seq), 0) + 1).where(
                    RunEvent.run_id == run_id
                )
            )
            s.add(
                RunEvent(
                    run_id=run_id,
                    seq=next_seq,
                    event=ev.type.value,
                    event_id=ev.event_id,
                    timestamp=ev.timestamp,
                    data=ev.data,
                )
            )
        return next_seq


async def fetch_events(run_id: UUID, after_seq: int = 0, *, claims=None) -> list[dict]:
    async with SessionLocal() as s:
        rows = (
            await s.execute(
                select(RunEvent, Run.thread_id)
                .join(Run, Run.id == RunEvent.run_id)
                .where(RunEvent.run_id == run_id, RunEvent.seq > after_seq)
                .order_by(RunEvent.seq)
            )
        ).all()
        return [
            {
                "run_id": e.run_id,
                "seq": e.seq,
                "event": e.event,
                "event_id": e.event_id,
                "timestamp": e.timestamp,
                "thread_id": thread_id,
                "data": e.data,
            }
            for e, thread_id in rows
        ]


async def get_run(run_id: UUID) -> dict | None:
    async with SessionLocal() as s:
        r = await s.get(Run, run_id)
        if not r:
            return None
        return {
            "id": r.id,
            "status": r.status,
            "result": r.result,
            "error": r.error,
            "on_disconnect": r.on_disconnect,
        }