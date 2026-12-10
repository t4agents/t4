from langchain.tools import ToolRuntime, tool

from ...domain.models import Context
from ...domain.overview_registry import DATA_SOURCES


@tool
def query_information(source: str, question: str, runtime: ToolRuntime[Context]) -> dict:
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
