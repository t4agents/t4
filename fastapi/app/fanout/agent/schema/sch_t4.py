from pydantic import BaseModel, Field


class CreateRequest(BaseModel):
    query: str = Field(min_length=1, max_length=8000)
    conversation_id: str | None = None


class DispatchIn(BaseModel):
    query: str = Field(min_length=1, max_length=8000)
    conversation_id: str | None = None


class DispatchOut(BaseModel):
    request_id: str
    route: str
    reply: str
    actions: list[dict] = Field(default_factory=list)