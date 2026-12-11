# backend/events/emitter.py
# 把业务数据“包成信封” + 序列化成 SSE 帧
# 放 emitter.py = 信封构造和序列化只写一份，runner（生产者）和 api（传输层）都依赖它，不互相依赖。 这就是 AGENTS.md 说的“Stream 负责 transport”——emitter 是 transport 的底层原语，runner 不关心 SSE 长什么样，api 不关心事件怎么造。
from __future__ import annotations

import json
import uuid
from datetime import datetime, UTC

from app._events.generated.run_event_v1 import RunEventType, RunEventV1


# 造信封 输入：业务侧的碎片信息（哪个 run、第几号、什么类型、业务数据）。
# 输出：一个完整的 RunEventV1 信封——它自动补上业务代码不该操心的字段：
def make_event(*, run_id: uuid.UUID, thread_id: str, sequence: int, type: RunEventType, data: dict) -> RunEventV1:
    return RunEventV1(
        schema_version=1,
        event_id=f"evt_{uuid.uuid4().hex}",
        sequence=1,          # 落库前传 0，落库后真实 seq 由 append_event 返回
        run_id=f"run_{run_id}",
        thread_id=thread_id,
        type=type,
        timestamp=datetime.now(UTC),
        data=data,
    )

# sse_frame —— 序列化成 SSE 线格式. 三个要点：
# id: 用 ev.sequence —— 这是 SSE 的 Last-Event-ID 机制依赖的游标。前端断线重连时，浏览器/fetch 把 Last-Event-ID: 3 发回来，后端从 seq=4 replay。id 必须等于 sequence，否则续播错位。
# event: 用 ev.type.value —— SSE 的 event 类型（run.started），前端 addEventListener("run.started", ...) 或 parser 按它分派。
# data: 是整条 envelope 的 JSON —— model_dump(mode='json') 把 datetime 转 ISO 字符串、StrEnum 转值，ensure_ascii=False 保留中文。前端 parser 解析 data: 拿到完整 envelope，isRunEventV1 校验通过。
def sse_frame(ev: RunEventV1) -> str:
    return (
        f"id: {ev.sequence}\n"
        f"event: {ev.type.value}\n"
        f"data: {json.dumps(ev.model_dump(mode='json'), ensure_ascii=False)}\n\n"
    )
    
    
# run_agent 产出 (kind, payload)
#     ↓
# runner._emit:
#     seq = append_event(...)                    ← 落库拿 seq
#     ev  = make_event(sequence=seq, ...)        ← emitter: 造信封
#     publish(run_id, ev)                        ← 广播 RunEventV1 对象
#     ↓
# api.stream():
#     replay: fetch_events → make? 不，DB 存的要重建 RunEventV1
#     live:   q.get() → ev
#     yield sse_frame(ev)                        ← emitter: 转 SSE 帧