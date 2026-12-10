from psycopg.types.json import Jsonb


async def create_request(pool, user_id: str, query: str, conversation_id: str | None) -> str:
    async with pool.connection() as conn:
        cur = await conn.execute(
            "insert into requests (user_id, query, conversation_id) values (%s, %s, %s) returning id",
            (user_id, query, conversation_id),
        )
        row = await cur.fetchone()
        return str(row["id"])


async def finish_request(pool, request_id: str, status: str, route: str | None, result: dict) -> None:
    async with pool.connection() as conn:
        await conn.execute(
            "update requests set status=%s, route=%s, result=%s, updated_at=now() where id=%s",
            (status, route, Jsonb(result), request_id),
        )
