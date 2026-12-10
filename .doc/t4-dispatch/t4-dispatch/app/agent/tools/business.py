from langchain.tools import ToolRuntime, tool

from ...domain.models import Context
from ...domain.overview_registry import CAPABILITIES


@tool
def run_business_task(capability: str, instruction: str, runtime: ToolRuntime[Context]) -> dict:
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
