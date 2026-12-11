from fastapi import APIRouter

from .t4_employee import employeeRou
from .t4_entry import entryRou
from .t4_history import historyRou
from .t4_period import periodRou
from .t4_schedule import scheduleRou
from .t4ai_overview import t4aiRou
from ..t4ai.t4ai_sse import rouSSE

rouT4 = APIRouter()

rouT4.include_router(employeeRou)
rouT4.include_router(entryRou)
rouT4.include_router(historyRou)
rouT4.include_router(periodRou)
rouT4.include_router(scheduleRou)
rouT4.include_router(t4aiRou)
rouT4.include_router(rouSSE)