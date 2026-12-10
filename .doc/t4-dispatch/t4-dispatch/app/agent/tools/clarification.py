from langchain.tools import tool


@tool
def ask_clarification(question: str) -> dict:
    """Ask the user a question when the request is ambiguous or missing required details."""
    return {"ok": True, "kind": "clarification", "question": question}
