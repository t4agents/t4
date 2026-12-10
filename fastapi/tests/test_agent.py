import pytest
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langgraph.checkpoint.memory import InMemorySaver

from app.agent.dispatcher import build_agent
from app.runner import run_request


class ScriptedModel(BaseChatModel):
    script: list
    i: int = 0

    @property
    def _llm_type(self):
        return "scripted"

    def bind_tools(self, tools, **kw):
        return self

    def _generate(self, messages, stop=None, run_manager=None, **kw):
        msg = self.script[min(self.i, len(self.script) - 1)]
        self.i += 1
        return ChatResult(generations=[ChatGeneration(message=msg)])


def call(name, args):
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": f"c{name}"}])


async def dispatch(script, scopes, query="q"):
    agent = build_agent(ScriptedModel(script=script), InMemorySaver())
    out = [i async for i in run_request(agent, request_id="r1", user_id="u1", scopes=scopes, query=query)]
    assert out[-1]["event"] == "result"
    return out[-1]["result"]


async def test_business_route_with_scope():
    r = await dispatch([call("run_business_task", {"capability": "create_order", "instruction": "x"}),
                        AIMessage("Order is being created.")], {"orders:write"})
    assert r["route"] == "business_execution" and r["actions"][0]["ok"]


async def test_scope_enforced_in_tool_not_prompt():
    r = await dispatch([call("run_business_task", {"capability": "create_order", "instruction": "x"}),
                        AIMessage("Not allowed.")], set())
    assert r["route"] == "none" and "not permitted" in r["actions"][0]["error"]


async def test_hallucinated_source_rejected():
    r = await dispatch([call("query_information", {"source": "secret_db", "question": "?"}),
                        AIMessage("No such source.")], {"docs:read"})
    assert not r["actions"][0]["ok"]


async def test_information_and_clarify():
    r = await dispatch([call("query_information", {"source": "docs_rag", "question": "refund policy?"}),
                        AIMessage("Looking it up.")], {"docs:read"})
    assert r["route"] == "information_analytics"
    r = await dispatch([call("ask_clarification", {"question": "Which customer?"}),
                        AIMessage("Which customer?")], set())
    assert r["route"] == "clarify"
