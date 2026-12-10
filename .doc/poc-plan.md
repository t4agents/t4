# PoC Plan: Intent-Driven Orchestration Layer (T4 Payroll)

**Status:** Not started
**Last updated:** 2026-12-09

RULE 1: I want to adopt a i learn you teach model. basically, you explain each step, and do coding step by step so i can digesting each module. Output one file each time, and explain context.
RULE 2: Don't guess. Don't assume. Never IF. If you need say IF, ask me to confirm. When you need branches/options, ask me to pick one route for you.



1. What the PoC proves

> Any request, including ones nobody planned for, is routed correctly. The route, target, freshness and side-effect intent are validated by the server, and the request lands on a path that returns an answer with provenance.

This is the topmost layer of the platform. Everything below it (business runtime, query runtime, executors, backend) only runs after this layer decides.

**Name:** intent-driven orchestration layer, built as a compound AI system.
Internal terms: `router` (LLM classification), `dispatcher` (code that sends a validated decision to an executor), `orchestrator` (the whole request layer).

## 2. Scope

### In

- Request envelope and `RouteDecision` contract
- LLM router with structured output (route, target, freshness, side-effect intent, sub-requests, clarification)
- Server-side validation of router output; an information request can never start a business action
- Minimal capability and data source catalogs
- Dispatcher with one working executor per route:
  - Web research (real search, official sources preferred, citations)
  - SQL analytics (small semantic layer, 2-3 metrics, deterministic compiler, read-only, tenant filter)
  - RAG (pgvector, a handful of documents loaded by script, tenant filter, citations)
  - General reasoning
  - Business execution (stub: returns "would start `<capability>` with these parameters")
  - Hybrid (parallel sub-requests, composed answer)
- Result composer: separates retrieved facts, calculated values and assumptions
- Chat UI: shows chosen route, sources and clarification prompts

### Out (next stages)

- Business runtime (Temporal, task graph, blackboard, progressive inputs)
- "+" data ingestion (upload, column mapping, staging)
- T4 slips, real payroll operations, tax math
- Approval gates (FastAPI-enforced, outside the AI layer)
- Multi-tenant hardening, load testing, regions other than Ontario

## 3. Stack and setup decisions


| Item                | Decision                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Frontend            | React (existing Overview page)                                                                 |
| Backend             | FastAPI                                                                                        |
| Database            | PostgreSQL on Aiven, connection in`.env` (no Docker)                                           |
| Vector search       | `pgvector` on Aiven. Verify early: `CREATE EXTENSION vector` (depends on plan and permissions) |
| LLM / orchestration | Anthropic via LangChain / LangGraph (assumed, confirm)                                         |
| Workflow engine     | Temporal,**not used in this stage**                                                            |
| Code location       | New folder beside the React app (assumed, confirm)                                             |

## 4. Modules

Teaching format for each module: **Concept** (why it exists) -> **Build** (small files) -> **Run** (how to verify) -> **Checkpoint** (2-3 questions). Move on when ready.

- [ ]  **0. Skeleton.** FastAPI, Aiven Postgres + pgvector check, React Overview page sending to `/api/requests`.
  *Done when:* a message reaches the backend and a response streams back.
- [ ]  **1. Request envelope and RouteDecision contract.** Pydantic models, request store.
  *Done when:* a request and its decision persist.
- [ ]  **2. Registries.** A few capabilities and data sources as YAML, loader and validator.
  *Done when:* a malformed file is rejected with a clear error.
- [ ]  **3. The router.** LangGraph, structured output.
  *Done when:* "latest CRA change" returns web research with freshness `recent`, and "run payroll" returns business execution.
- [ ]  **4. Route validation.** IDs exist, permissions, side-effect rules.
  *Done when:* an info question cannot produce a business route, and a made-up ID is rejected.
- [ ]  **5. Web research and general reasoning executors.**
  *Done when:* a fresh CRA question returns an answer with source URLs and retrieval date.
- [ ]  **6. SQL analytics.** Semantic layer, typed query, compiler, read-only run.
  *Done when:* "December payroll expense" returns an exact number with metric definition and period.
- [ ]  **7. RAG.** Ingest script, retrieval, citations.
  *Done when:* a policy question is answered from a document and cites it.
- [ ]  **8. Hybrid.** Parallel sub-requests, evidence normalization, composer.
  *Done when:* a mixed question combines SQL and web results, and one failed branch still returns partial results.
- [ ]  **9. UI polish and trace.** Show route and sources, log each decision, replay a scenario file.
  *Done when:* one command replays all sample requests and shows each routing decision.

Modules 3 and 4 hold the core idea. Spend the most time there.

## 5. Principles to keep

1. The LLM proposes; the server validates and authorizes.
2. Safety line = side effects. Anything that writes or has legal effect goes through the closed capability registry and FastAPI. Read-only questions may use any approved source kind.
3. SQL for exact numbers (semantic layer + deterministic compiler, never free-form LLM SQL). RAG for documents. Web search for current public information. Do not use RAG for exact totals.
4. Freshness decides web vs. knowledge ("yesterday", "latest", "current" -> search).
5. Every answer carries provenance: source, retrieval time, metric definition, assumptions.
6. "I couldn't find or verify this" is a valid answer.
7. Mask or avoid sensitive payroll data (SIN, bank details) in prompts and logs.

## 6. Open items

- [ ]  Sample DB access (for designing the semantic layer)
- [ ]  Confirm Anthropic as the model provider and an API key in `.env`
- [ ]  Confirm code folder location
- [ ]  Confirm `pgvector` is available on the Aiven plan
- [ ]  Confirm reading of scope: real, minimal executors behind each route (not just router labels); business route stays a stub
- [ ]  Decide on conversation-continuity rule (replies to a waiting execution bind to it, not re-routed) before the business runtime stage

## 7. Working limits

- The assistant cannot run Aiven, external search or the full stack in its own environment. Pure logic (schemas, validators, router prompts on sample inputs, SQL compiler) is tested there; integration steps are run by you locally with results reported back.

## 8. Next stages (after this PoC)

1. Business runtime: Temporal + LangGraph, task graph, blackboard, progressive input, `payroll.run` as first real capability.
2. "+" ingestion pipeline: classify, map columns (LLM proposes, code applies), stage, review, commit via FastAPI.
3. Judgment on staged data using cited web lookups.
4. T4 and other capabilities.
