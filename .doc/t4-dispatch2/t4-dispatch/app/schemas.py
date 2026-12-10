from pydantic import BaseModel, Field


class CreateRequest(BaseModel):
    query: str = Field(min_length=1, max_length=8000)
    conversation_id: str | None = None
