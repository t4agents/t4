# app/broadcast.py
import asyncio
from uuid import UUID
from app._events.generated.run_event_v1 import RunEventV1

_subscribers: dict[UUID, set[asyncio.Queue[RunEventV1]]] = {}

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

def publish(run_id: UUID, event: RunEventV1) -> None:
    for q in list(_subscribers.get(run_id, ())):
        try:
            q.put_nowait(event)
        except asyncio.QueueFull:
            pass  # 慢订阅者丢事件，靠 replay 补