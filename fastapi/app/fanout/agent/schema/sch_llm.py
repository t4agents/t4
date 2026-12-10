# main.py
from pydantic import BaseModel, Field
from typing_extensions import TypedDict
# ---------------------------
# 1. Request schema
# ---------------------------
class LLMRequest(BaseModel):
    prompt: str

# ---------------------------
# 2. Define the state for LangGraph
# ---------------------------
class LLMState(TypedDict):
    prompt: str
    llm_output: str
    token_count: int

class State(TypedDict):
    text: str


class CreateRequest(BaseModel):
    query: str = Field(min_length=1, max_length=8000)
    conversation_id: str | None = None
