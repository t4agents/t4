"""Dispatcher agent: a tool-calling agent that routes a request to a domain tool.

Authorization lives inside the tools (from the verified Context), not in the prompt.
"""

from typing import Any

from langchain.agents import create_agent

from ..domain.models import Context
from .tools.business import run_business_task
from .tools.clarification import ask_clarification
from .tools.information import query_information

TOOLS = [run_business_task, query_information, ask_clarification]


def build_agent(model: Any, checkpointer: Any = None):
    """`model` is a chat model or a "provider:model" string."""
    return create_agent(model, TOOLS, context_schema=Context, checkpointer=checkpointer)
