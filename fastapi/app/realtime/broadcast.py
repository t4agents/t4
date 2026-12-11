# app/broadcast.py
import asyncio
from uuid import UUID

_subscribers: dict[UUID, set[asyncio.Queue]] = {}

def subscribe(run_id: UUID) -> asyncio.Queue:
    q: asyncio.Queue = asyncio.Queue(maxsize=1000)
    _subscribers.setdefault(run_id, set()).add(q)
    return q

def unsubscribe(run_id: UUID, q: asyncio.Queue) -> None:
    s = _subscribers.get(run_id)
    if s:
        s.discard(q)
        if not s:
            _subscribers.pop(run_id, None)

def publish(run_id: UUID, event: dict) -> None:
    for q in list(_subscribers.get(run_id, ())):
        try:
            q.put_nowait(event)
        except asyncio.QueueFull:
            pass  # 慢订阅者丢事件，靠 replay 补