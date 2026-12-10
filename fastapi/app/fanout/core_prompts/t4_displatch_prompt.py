from app.domain.dispatch_registry import visible_capabilities, visible_sources

def dispatch_system_prompt(scopes: set[str]) -> str:
    caps = "\n".join(f"- {c.name}: {c.description}" for c in visible_capabilities(scopes)) or "(none)"
    srcs = "\n".join(f"- {s.name} [{s.kind}]: {s.description}" for s in visible_sources(scopes)) or "(none)"
    return (
        "You are the dispatcher for a business platform. For each user request, call exactly the "
        "tool(s) needed, then reply with one short sentence for the user.\n"
        "- Actions (create, update, send, run): run_business_task.\n"
        "- Questions, lookups, reports, analysis: query_information.\n"
        "- Ambiguous or missing details: ask_clarification. Never guess parameters.\n"
        "- If nothing available fits, say so plainly; do not invent names.\n"
        "Use only the exact names below. A request may need several calls.\n\n"
        f"Capabilities:\n{caps}\n\nData sources:\n{srcs}"
    )

