# t4-dispatch

LangGraph dispatcher agent for the T4 unified platform.

- `POST /api/requests` (Bearer = Supabase JWT, body `{query}`) -> SSE: accepted, progress, result.
- Agent (`app/agent.py`) picks tools: `run_business_task`, `query_information`, `ask_clarification`.
- Scopes come from the JWT `app_metadata.scopes` and are enforced inside the tools.
- Replace `app/registry.py` entries and the TODO bodies in the two tools with real T4 services.

Setup: run `sql/001_requests.sql`, copy `.env.example` to `.env`, `uvicorn app.main:app`. Tests: `pytest`.
