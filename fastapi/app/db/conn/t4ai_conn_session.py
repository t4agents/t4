# SSE 对这个引擎的特殊要求
# SSE 场景	对引擎/session 的要求
# 一个 run 跑几十秒到几分钟	绝不能把 DB 连接持有整个 run 的生命周期——连接池会被长 run 耗尽
# 后台 task 和 SSE 订阅并发写/读	池要够大，但更重要的是每次写库都短借短还
# 多个客户端同时订阅同一 run	读事件要短事务，不能长占连接
# 客户端断开频繁	session 必须能随 task 取消而干净释放（async with 保证）
# 事件逐条写入	每条 append_event 是独立短事务，不是一个大事务
# 一句话：SSE 的正确姿势是「短连接、短事务、高频借还」，而不是「一个 session 贯穿全程」。 我 Step 3 的设计正好符合——但要把这个意图写明确，并调几个参数。


# tep 3 的引擎就是给 AI/SSE 专用的，但"好使"的关键不是把池开大，而是：

# 引擎参数：pool_pre_ping + pool_timeout=10 + pool_recycle + pool_use_lifo + statement_timeout + idle_in_transaction_session_timeout —— 全部为"长 run 期间连接可能出问题"兜底。

# 用法铁律：session 绝不跨 run 生命周期，每个 store 函数 async with SessionLocal() 短借短还；run 跑 3 分钟期间不占 DB 连接。

# SSE 订阅：replay 走 DB（短）、live 走内存（零 DB）。
# app/conn/conn_sse.py
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from app.config import get_settings_singleton
settings = get_settings_singleton()

# ── 引擎：AI/SSE 专用，短借短还 ──────────────────────────────
engine = create_async_engine(
    settings.T4_AIVEN_ADMIN,
    echo=settings.DB_ECHO,
    pool_pre_ping=True,          # 长 run 期间连接可能被 PG 断开，借出前 ping 一下
    pool_size=settings.DB_POOL_SIZE,          # 常驻连接（默认 10）
    max_overflow=settings.DB_POOL_MAX_OVERFLOW,  # 峰值溢出（默认 5）
    pool_timeout=settings.DB_POOL_TIMEOUT_SEC,             # 借不到连接最多等 10s，快速失败而不是挂死
    pool_recycle=1800,           # 30min 回收，防 PG / 中间件掐长连接
    pool_use_lifo=True,          # LIFO：优先复用热连接，减少新建，SSE 高频借还更省
    connect_args={
        "server_settings": {
            "application_name": "ai_sse",     # pg_stat_activity 里一眼认出
            "statement_timeout": "30000",     # 单条 SQL 30s 上限，防慢查询拖住连接
            "idle_in_transaction_session_timeout": "60000",  # 事务空闲 60s 自动杀，防泄漏
        },
    },
)

# ── Session 工厂：不绑事务，每次用 async with 短借短还 ─────────
SessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,   # commit 后还能读对象属性（避免额外 SELECT）
    autoflush=False,          # 手动控制 flush 时机
)

# async def get_session() -> AsyncSession:
#     """FastAPI 依赖 / 后台 task 通用 session 工厂。"""
#     async with SessionLocal() as session:
#         yield session
        
async def dispose_engine():
    await engine.dispose()