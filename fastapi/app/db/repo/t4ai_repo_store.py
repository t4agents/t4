# app/store.py
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from app.db.conn.t4ai_conn_session import SessionLocal
from app.db.models.t4ai.t4ai_runs import Run, RunEvent
from uuid import UUID


TERMINAL = {"completed", "failed", "cancelled"}


async def create_run(
    query: str, idempotency_key: str | None, on_disconnect: str
) -> tuple[UUID, bool]:
    """返回 (run_id, created)。幂等命中返回 created=False。"""
    async with SessionLocal() as s:
        if idempotency_key:
            row = await s.scalar(
                select(Run).where(Run.idempotency_key == idempotency_key)
            )
            if row:
                return row.id, False
        run = Run(
            query=query, idempotency_key=idempotency_key, on_disconnect=on_disconnect
        )
        s.add(run)
        await s.commit()
        return run.id, True


async def set_status(
    run_id: UUID, status: str, *, result: dict | None = None, error: str | None = None
) -> None:
    async with SessionLocal() as s:
        run = await s.get(Run, run_id)
        if not run:
            return
        run.status = status
        if status == "running" and run.started_at is None:
            run.started_at = func.now()
        if status in TERMINAL:
            run.finished_at = func.now()
        if result is not None:
            run.result = result
        if error is not None:
            run.error = error
        await s.commit()


async def append_event(run_id: UUID, event: str, data: dict) -> int:
    """写事件并返回 seq。用 INSERT ... SELECT MAX+1 在事务里保证连续。"""
    async with SessionLocal() as s:
        async with s.begin():
            # 行锁 run，避免并发 append 撞 seq
            await s.execute(select(Run.id).where(Run.id == run_id).with_for_update())
            next_seq = await s.scalar(
                select(func.coalesce(func.max(RunEvent.seq), 0) + 1).where(
                    RunEvent.run_id == run_id
                )
            )
            s.add(RunEvent(run_id=run_id, seq=next_seq, event=event, data=data))
        return next_seq


async def fetch_events(run_id: UUID, after_seq: int = 0) -> list[dict]:
    async with SessionLocal() as s:
        rows = (
            await s.scalars(
                select(RunEvent)
                .where(RunEvent.run_id == run_id, RunEvent.seq > after_seq)
                .order_by(RunEvent.seq)
            )
        ).all()
        return [{"seq": r.seq, "event": r.event, "data": r.data} for r in rows]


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



