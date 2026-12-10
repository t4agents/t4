"""Dispatcher agent.

A tool-calling agent decides what to do with a request. The two domains are
exposed as tools (stubs for now; each becomes a subgraph/sub-agent later):

  run_business_task   -> business execution
  query_information   -> information & analytics
  ask_clarification   -> ask the user instead of guessing

Authorization is enforced inside the tools from `Context` (taken from the
verified JWT, never from model output), so a prompt-injected or confused model
cannot reach a capability or source the user lacks scope for.
"""

from typing import Any

from langchain.agents import create_agent
from langchain.tools import ToolRuntime, tool

from app.domain.dispatch_registry import CAPABILITIES, DATA_SOURCES, visible_capabilities, visible_sources
from app.domain.dispatch_context import UserContext


@tool
def run_business_task(capability: str, instruction: str, runtime: ToolRuntime[UserContext]) -> dict:
    """Perform an action (create/update/send/run) using one named capability.

    Args:
        capability: exact capability name from the available list.
        instruction: what to do, with all parameters the user gave.
    """
    cap = CAPABILITIES.get(capability)
    if cap is None:
        return {"ok": False, "error": f"unknown capability '{capability}'"}
    if cap.scope not in runtime.context.scopes:
        return {"ok": False, "error": f"not permitted to use '{capability}'"}
    # TODO: Intent & Scope Resolver -> Dynamic Graph Planner -> Business Task Runtime.
    return {"ok": True, "kind": "business_execution", "status": "planned",
            "capability": capability, "instruction": instruction}


@tool
def query_information(source: str, question: str, runtime: ToolRuntime[UserContext]) -> dict:
    """Answer a question or run an analysis against one named data source.

    Args:
        source: exact data source name from the available list.
        question: the question to answer, self-contained.
    """
    src = DATA_SOURCES.get(source)
    if src is None:
        return {"ok": False, "error": f"unknown data source '{source}'"}
    if src.scope not in runtime.context.scopes:
        return {"ok": False, "error": f"not permitted to query '{source}'"}
    # TODO: Query Planner -> Query Plan Validator -> Query Runtime (pgvector/SQL/web/API).
    return {"ok": True, "kind": "information_analytics", "status": "planned",
            "source": source, "question": question}


@tool
def ask_clarification(question: str) -> dict:
    """Ask the user a question when the request is ambiguous or missing required details."""
    return {"ok": True, "kind": "clarification", "question": question}


TOOLS = [run_business_task, query_information, ask_clarification]


