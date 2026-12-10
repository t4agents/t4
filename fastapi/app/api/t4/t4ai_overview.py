import json
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_zjwt
from app.db.conn.pgconn import get_rls_conn
from app.db.models.t4.m_payroll_entry import PayrollEntryDB
from app.schemas.sch_ai import JWType

from app.fanout.agent.schema.sch_llm import CreateRequest
from app.domain.dispatch_context import User

t4aiRou = APIRouter()

def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _to_db_dict(payroll_entry: PayrollEntryDB) -> dict[str, Any]:
    return {
        column.name: getattr(payroll_entry, column.name)
        for column in payroll_entry.__table__.columns
    }

@t4aiRou.post("/ai/requests")
async def post_request(body: CreateRequest, user: User = Depends(current_user)):
    """Persist the envelope, dispatch via the agent, stream progress as SSE."""
    pool, agent = app.state.pool, app.state.agent
    rid = await create_request(pool, user.id, body.query, body.conversation_id)

    async def stream():
        yield _sse("accepted", {"request_id": rid})
        try:
            async for item in run_request(agent, request_id=rid, user_id=user.id,
                                          scopes=user.scopes, query=body.query):
                if item["event"] == "progress":
                    yield _sse("progress", {"node": item["node"]})
                else:
                    res = item["result"]
                    await finish_request(pool, rid, "completed", res["route"], res)
                    yield _sse("result", res)
        except Exception as e:  # noqa: BLE001 - surface to client, record failure
            await finish_request(pool, rid, "failed", None, {"error": str(e)})
            yield _sse("error", {"request_id": rid, "message": "dispatch failed"})

    return StreamingResponse(stream(), media_type="text/event-stream")














@t4aiRou.get("/get_payroll_entry_list", response_model=list[PEOut])
async def get_payroll_entry_list(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    zjwt: JWType = Depends(get_zjwt),
    db: AsyncSession = Depends(get_rls_conn),
):
    sbu_client_id = zjwt.zcid
    if sbu_client_id is None:        raise ValueError("sbu_client_id is missing in the JWT")
    entries = await fetch_payroll_entries(sbu_client_id, db)
    return [PEOut(**_to_db_dict(entry)) for entry in entries[skip : skip + limit]]


@t4aiRou.post("/post_payroll_entry_edit", response_model=PEOut)
async def post_payroll_entry_edit(
    payload: PEUpdate,
    zjwt: JWType = Depends(get_zjwt),
    db: AsyncSession = Depends(get_rls_conn),
):
    entry = await edit_payroll_entry(payload, zjwt, db)
    return PEOut(**_to_db_dict(entry))


@t4aiRou.post("/post_payroll_entry_add_employees", response_model=list[PEOut])
async def post_payroll_entry_add_employees(
    payload: PEAddEmployee,
    zjwt: JWType = Depends(get_zjwt),
    db: AsyncSession = Depends(get_rls_conn),
):
    entries = await add_entry_employees(payload, zjwt, db)
    return [PEOut(**_to_db_dict(entry)) for entry in entries]


@t4aiRou.post("/post_payroll_entry_finalize", response_model=PayrollFinalizeOut)
async def post_payroll_entry_finalize(
    zjwt: JWType = Depends(get_zjwt),
    db: AsyncSession = Depends(get_rls_conn),
):
    out = await finalize_payroll_entries(zjwt, db)
    return PayrollFinalizeOut(**out)
