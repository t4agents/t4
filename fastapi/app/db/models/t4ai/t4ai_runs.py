from uuid import UUID
from datetime import datetime

from sqlalchemy import String, Text, BigInteger, ForeignKey, DateTime, Index, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.sql import func

from app.db.models.too.ai_base import Base, BaseMixin


class Run(Base, BaseMixin):
    __tablename__ = "runs"

    idempotency_key: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    thread_id: Mapped[str] = mapped_column(String(120), nullable=False)   # ← 新增：replay 要用
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending", server_default="pending")
    query: Mapped[str] = mapped_column(Text, nullable=False)
    result: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    on_disconnect: Mapped[str] = mapped_column(String(16), nullable=False, default="continue", server_default="continue")

    events: Mapped[list["RunEvent"]] = relationship(
        back_populates="run", cascade="all, delete-orphan", order_by="RunEvent.seq"
    )

class RunEvent(Base, BaseMixin):
    __tablename__ = "run_events"

    run_id: Mapped[UUID] = mapped_column(Uuid,       ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True)
    seq: Mapped[int] = mapped_column(BigInteger, primary_key=True)  # 每个 run 内自增，作为 SSE id
    event: Mapped[str] = mapped_column(String(32), nullable=False)          # type.value
    event_id: Mapped[str] = mapped_column(String(80), nullable=False)       # ← 新增
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)  # ← 新增
    data: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    run: Mapped[Run] = relationship(back_populates="events")

    __table_args__ = (Index("ix_run_events_run_seq", "run_id", "seq"),)