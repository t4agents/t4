from typing import Any

from langchain.agents import create_agent

from app.fanout.core_tools.t4_tools import TOOLS
from app.domain.dispatch_context import UserContext

def build_agent(model: Any, checkpointer: Any = None):
    """`model` is a chat model or a "provider:model" string."""
    return create_agent(model, TOOLS, context_schema=UserContext, checkpointer=checkpointer)
