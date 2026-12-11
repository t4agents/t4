# backend/events/emitter.py
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

from app._events.generated.run_event_v1 import RunEventType, RunEventV1


def make_event(*, run_id: int, thread_id: str, sequence: int, type: RunEventType, data: dict) -> RunEventV1:
    return RunEventV1(
        schema_version=1,
        event_id=f"evt_{uuid.uuid4().hex}",
        sequence=sequence,
        run_id=f"run_{run_id}",
        thread_id=thread_id,
        type=type,
        timestamp=datetime.now(timezone.utc),
        data=data,
    )


def sse_frame(ev: RunEventV1) -> str:
    return (
        f"id: {ev.sequence}\n"
        f"event: {ev.type.value}\n"
        f"data: {json.dumps(ev.model_dump(mode='json'), ensure_ascii=False)}\n\n"
    )