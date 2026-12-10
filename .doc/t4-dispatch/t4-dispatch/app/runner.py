"""Runs one request through the dispatcher agent and shapes the outcome."""

import json
from collections.abc import AsyncIterator

from langchain_core.messages import ToolMessage

from .agent.prompts import system_prompt
from .domain.models import Context


def summarize(messages: list) -> dict:
    """Collect tool outcomes + the agent's final sentence into a client-facing result."""
    actions = []
    for m in messages:
        if isinstance(m, ToolMessage):
            try:
                actions.append(json.loads(m.content) if isinstance(m.content, str) else m.content)
            except ValueError:
                actions.append({"ok": False, "error": str(m.content)})
    reply = next((m.content for m in reversed(messages) if m.type == "ai" and m.content), "")
    kinds = {a.get("kind") for a in actions if a.get("ok")}
    route = ("clarify" if "clarification" in kinds
             else "business_execution" if "business_execution" in kinds
             else "information_analytics" if "information_analytics" in kinds
             else "none")
    return {"route": route, "reply": reply if isinstance(reply, str) else str(reply), "actions": actions}


async def run_request(agent, *, request_id: str, user_id: str, scopes: set[str], query: str) -> AsyncIterator[dict]:
    """Yields {"event": "progress"|"result", ...}. The final item is always the result."""
    ctx = Context(user_id=user_id, request_id=request_id, scopes=scopes)
    payload = {"messages": [
        {"role": "system", "content": system_prompt(scopes)},
        {"role": "user", "content": query},
    ]}
    config = {"configurable": {"thread_id": request_id}}
    final: list = []
    async for mode, chunk in agent.astream(payload, config, context=ctx, stream_mode=["updates", "values"]):
        if mode == "updates":
            for node in chunk:
                yield {"event": "progress", "node": node}
        else:
            final = chunk["messages"]
    yield {"event": "result", "result": {**summarize(final), "request_id": request_id}}
