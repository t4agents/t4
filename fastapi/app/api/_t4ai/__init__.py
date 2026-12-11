from fastapi import APIRouter

from .t4ai_api_sse import rouSSE

rouT4AI = APIRouter()

rouT4AI.include_router(rouSSE)