POST /runs
   │
   ▼
┌─────────────────────────────────────────────┐
│ 1. Router / Classifier                       │  ← 判定 simple vs hybrid
│    (轻量，不持久化)                           │
└───────────────┬─────────────────────────────┘
                │
     simple ────┴──── hybrid / complex
       │                    │
       ▼                    ▼
  直接执行           ┌──────────────────────────┐
  (现有 agent)       │ 2. Query Runtime (DAG)    │  ← 持久化 plan/step/evidence
                     │   - Planner               │
                     │   - Scheduler (并发)       │
                     │   - Normalizer            │
                     │   - Synthesizer           │
                     └──────────┬───────────────┘
                                │
                                ▼
                     ┌──────────────────────────┐
                     │ 3. Evidence Store         │  ← provenance/units/periods
                     └──────────────────────────┘

一、先厘清它和现有代码的关系
你现在的链路是：

text
POST /runs → create_run(存 runs 表) → spawn(后台 task) → run_request(agent.astream) → 流式事件
新需求的 Hybrid Query 不是要替换这条链路，而是在 run_request 内部（或替代它）插入一个"查询运行时"，这个运行时负责：

把一条 query 规划成 DAG（SQL 分支 + Web 分支 + 归一化 + 综合）

并发执行独立分支

归一化证据（单位/期间/指标定义/provenance）

综合回答并带引用

部分失败时返回可用部分 + 标注缺失证据

注意你原文最后一句：「Simple lookups should not require a durable business execution.」——这是关键的分流条件：简单查询走轻量路径，不落 runs 表、不需要 DAG 持久化；只有 hybrid/complex 才走 durable 执行。所以第一步是判定 query 复杂度。

二、整体架构：三层
text
POST /runs
   │
   ▼
┌─────────────────────────────────────────────┐
│ 1. Router / Classifier                       │  ← 判定 simple vs hybrid
│    (轻量，不持久化)                           │
└───────────────┬─────────────────────────────┘
                │
     simple ────┴──── hybrid / complex
       │                    │
       ▼                    ▼
  直接执行           ┌──────────────────────────┐
  (现有 agent)       │ 2. Query Runtime (DAG)    │  ← 持久化 plan/step/evidence
                     │   - Planner               │
                     │   - Scheduler (并发)       │
                     │   - Normalizer            │
                     │   - Synthesizer           │
                     └──────────┬───────────────┘
                                │
                                ▼
                     ┌──────────────────────────┐
                     │ 3. Evidence Store         │  ← provenance/units/periods
                     └──────────────────────────┘
2.1 复杂度分类器（Router）
在 POST /runs 里，create_run 之前先跑一个轻量分类器（可以是规则 + 小模型，或直接复用主 LLM 的一次结构化输出）：

python
class QueryClass(str, Enum):
    SIMPLE = "simple"      # 单工具可解，无需持久化
    HYBRID = "hybrid"      # 多分支 + 综合，需要 DAG

def classify(query: str) -> QueryClass:
    # 规则示例：出现"compare/对比" + 多数据源关键词 → hybrid
    # 或调一次 LLM 输出 {"class": ..., "branches": [...]}
判定为 SIMPLE 时，完全不落 runs 表、不建 DAG，直接走现有 run_request（或更轻的同步路径），符合"simple lookups should not require durable business execution"。

判定为 HYBRID 时，才进入下面的持久化 DAG 运行时。

三、数据模型（DAG 持久化）
你说"query runtime 可复用 DAG 调度代码，但存 query-specific 的 plan/step state/attempts/evidence/results"。这意味着业务执行（business execution）和查询执行（query runtime）共享调度器，但分表存储。

建议的查询侧表结构（与现有 runs 表并列）：

text
runs                (已有: run_id, thread_id, query, idempotency_key, status, ...)
  │ 1:N
query_plans         (plan_id, run_id, dag_json, created_at)
  │ 1:N
query_steps         (step_id, plan_id, kind[sql|web|normalize|synthesize],
                     status, depends_on[], attempts, started_at, finished_at)
  │ 1:N
query_evidence      (evidence_id, step_id, source_type, provenance, unit,
                     period, metric_definition, payload_json, confidence)
  │ 1:N
query_results       (result_id, run_id, answer, citations_json, missing_evidence_json,
                     status[complete|partial|failed])
关键字段解释：

provenance：SQL 分支 = 表名 + 查询时间 + 行数；Web 分支 = URL + 抓取时间 + 标题

unit / period / metric_definition：归一化后的结构化元数据，是"Compare"能成立的前提

missing_evidence_json：部分失败时明确写出哪条分支缺了什么，直接对应你原文的「identify missing evidence」

attempts：每 step 的重试次数，便于幂等与可观测

与 business_execution 的 runs/tasks 分表，但调度器代码（DAG 拓扑排序、并发控制、重试）复用同一套，只是把存储适配到 query_* 表。

四、执行流程（对应你的 DAG 图）
以示例 "Compare our December 2024 payroll expense with the latest CRA payroll guidance." 为例：

Step 1：Planner 产出 DAG
json
{
  "nodes": [
    {"id": "sql_1",  "kind": "sql",  "tool": "payroll_expense",
     "args": {"metric": "payroll_expense", "period": "2024-12"}},
    {"id": "web_1",  "kind": "web",  "tool": "query_information",
     "args": {"query": "CRA payroll guidance latest", "trust": "official"}},
    {"id": "norm_1", "kind": "normalize", "depends_on": ["sql_1", "web_1"]},
    {"id": "synth_1","kind": "synthesize", "depends_on": ["norm_1"]}
  ],
  "edges": [["sql_1","norm_1"],["web_1","norm_1"],["norm_1","synth_1"]]
}
注意 sql_1 和 web_1 没有相互依赖 → 天然并发。

Step 2：Scheduler 并发执行独立分支
用 asyncio.gather（或复用现有 DAG 调度器的并发原语）：

python
async def execute_plan(plan, run_id):
    results = {}
    # 拓扑分层：同层无依赖的并发
    for layer in topo_layers(plan):
        layer_out = await asyncio.gather(
            *[run_step(s, run_id) for s in layer],
            return_exceptions=True,
        )
        for step, out in zip(layer, layer_out):
            if isinstance(out, Exception):
                await mark_step_failed(step, out)   # 记录 attempt + 错误
            else:
                results[step.id] = out
关键点：return_exceptions=True 保证一个分支失败不中断另一个分支——这正是"Run independent branches concurrently"和"if a branch fails, return partial result"的实现方式。

Step 3：Normalize evidence（归一化）
python
async def normalize(branch_results) -> list[Evidence]:
    evidences = []
    for r in branch_results:
        evidences.append(Evidence(
            source_type=r.source_type,          # sql | web
            provenance=r.provenance,            # 表名/URL + 时间戳
            unit=canonical_unit(r.unit),        # 统一成 e.g. "CAD"
            period=canonical_period(r.period),  # 统一成 e.g. "2024-12"
            metric_definition=r.metric_definition,  # 指标口径
            payload=r.payload,
        ))
    return evidences
归一化要解决的三个"Comparability"问题（对应你原文 "Preserve source provenance, units, periods, and metric definitions"）：

单位：CAD vs USD、千元 vs 元 → canonical 成同一单位

期间：Dec 2024、2024-12、Q4 2024 → canonical 成 2024-12

指标定义：payroll_expense 可能口径不同（含税/不含税、gross/net）→ 保留原始定义并标注是否可比

Step 4：Synthesize（综合，带引用）
python
prompt = f"""
以下是归一化后的证据（含 provenance）：
{evidences_json}

要求：
- 回答必须包含：指标定义、期间、CRA 引用（URL）
- 只做对比，不得从相关性推断因果
- 若某分支缺失，明确列出 missing evidence
"""
answer = await llm.ainvoke(prompt)
输出的 result 结构直接复用你现有 run_request 末尾的事件格式：

json
{
  "event": "result",
  "result": {
    "request_id": "...",
    "route": "hybrid",
    "routes": ["business_execution", "information_analytics"],
    "dispatches": [...],
    "results": [...],
    "evidence": [...],          // 新增：归一化证据
    "answer": "...",
    "citations": [...],         // 新增：CRA URL
    "missing_evidence": [...],  // 新增：部分失败时
    "status": "partial|complete"
  }
}
五、与现有代码的衔接点
5.1 POST /runs 改造
python
@rouSSE.post("/runs")
async def create(body: RunCreate):
    thread_id = f"thr_{uuid.uuid4().hex}"

    cls = classify(body.query)
    if cls == QueryClass.SIMPLE:
        # 轻量路径：不落 runs 表，直接流式返回
        return await run_simple(body.query, thread_id)

    # hybrid 才持久化
    run_id, created = await create_run(
        body.query, body.idempotency_key, body.on_disconnect,
        thread_id=thread_id, run_kind="hybrid",
    )
    if created:
        spawn_hybrid(run_id, thread_id, body.query)   # 新后台 task
    return {"run_id": run_id, "created": created}
5.2 复用现有 run_request 的流式协议
你的 run_request 已经在 yield progress + result 事件。Hybrid 运行时应该沿用同一套事件协议，额外加两类事件：

python
yield {"event": "progress", "node": "sql_1",  "request_id": ..., "step": "running"}
yield {"event": "progress", "node": "web_1",  "request_id": ..., "step": "running"}
yield {"event": "progress", "node": "norm_1", "request_id": ..., "step": "running"}
yield {"event": "progress", "node": "synth_1","request_id": ..., "step": "running"}
# 分支失败时：
yield {"event": "branch_failed", "step": "web_1", "reason": "timeout", "request_id": ...}
yield {"event": "result", "result": {..., "status": "partial", "missing_evidence": ["web_1: CRA guidance timeout"]}}
这样前端无需区分 simple/hybrid，事件消费方式不变。

5.3 复用 DAG 调度代码
你说"the query runtime may reuse DAG scheduling code"。具体做法：

抽出调度器接口 DAGScheduler，它只依赖 store: StepStore 和 executor: StepExecutor

business execution 用 BusinessStepStore；query runtime 用 QueryStepStore

调度逻辑（拓扑分层、并发、重试、attempts）只有一份

python
class DAGScheduler:
    def __init__(self, store: StepStore, executor: StepExecutor): ...
    async def run(self, dag) -> dict[step_id, StepResult]: ...
六、关键约束的落地检查表
你的要求	落地方式
Run independent branches concurrently	asyncio.gather(..., return_exceptions=True) 按拓扑层并发
Normalize before synthesis	norm_1 作为 synth 的强制前驱节点
Preserve provenance/units/periods/metric definitions	query_evidence 表的四个结构化字段
Do not infer causation from correlation	Synthesizer prompt 显式约束 + 输出 schema 里禁用因果措辞
If a branch fails, return partial + identify missing	return_exceptions=True + missing_evidence_json + status=partial
Simple lookups 不要求 durable execution	分类器分流，SIMPLE 不落 runs 表、不建 DAG
复用 DAG 调度代码但分表存	DAGScheduler 抽接口，QueryStepStore vs BusinessStepStore
七、建议的落地顺序（增量、可回滚）
先加分类器 + SIMPLE 轻量路径：不动现有 hybrid 逻辑，只把简单查询摘出去，验证"不持久化"链路。

*再建 query_ 四张表 + QueryStepStore**：空跑 DAG（只有 sql 单分支）验证持久化与调度复用。

加 Web 分支 + 并发：验证 gather + 部分失败。

加 Normalizer：先做单位/期间 canonical，指标定义保留原文。

最后接 Synthesizer + citations + missing_evidence：完成端到端 hybrid。

每一步都能独立上线、独立回滚，不会一次性把 POST /runs 改炸。

八、一句话总结
Hybrid Query Orchestration = 一个"分类器分流 + 可持久化 DAG 运行时（复用调度器、分表存 query 侧状态）+ 并发分支 + 归一化证据 + 带引用综合"的查询层。 它与现有 run_request 共享流式事件协议，与 business execution 共享调度代码但分表存储，并用 SIMPLE 分流保证轻查询不走 durable 路径。
