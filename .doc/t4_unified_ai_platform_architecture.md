# T4 Unified AI Platform Architecture

**Version:** 2.0\
**Status:** Architecture baseline

## 1. Purpose

T4 should provide one natural-language entry point for different kinds
of work:

-   Business operations: "Run payroll for the current pay period."
-   Public research: "What is the latest CRA publication?"
-   Live external data: "Toronto weather."
-   Internal knowledge: "What is our engineering cost?"
-   Structured analytics: "What was the December 2024 payroll expense?"
-   Hybrid questions: "Compare our December 2024 payroll expense with
    the latest CRA guidance."

These requests must not all be forced through the payroll workflow
engine. The recommended design has a common request-understanding and
routing layer followed by specialized processing paths.

> One natural-language entry point; multiple specialized execution
> systems.

## 2. Architectural principles

1.  Route before executing.
2.  Keep business execution distinct from information retrieval and
    analytics.
3.  Resolve business scope explicitly; never silently expand to adjacent
    workflows.
4.  Models select registered capabilities and sources; they do not
    invent executors or access paths.
5.  Keep payroll calculations, SQL execution, authorization, and state
    transitions deterministic.
6.  Support mixed requests by coordinating multiple source paths.
7.  Preserve provenance, timestamps, metric definitions, assumptions,
    and artifact lineage.
8.  Persist long-running business work and allow progressive input
    collection.
9.  Do not over-orchestrate simple lookups.
10. Reuse the existing T4 backend rather than replacing it.

## 3. Top-level architecture

``` text
                         USER / T4 UI
                              |
                    Natural-language request
                              |
              +---------------v----------------+
              | Request Understanding & Routing|
              | - classify request             |
              | - identify domain and target   |
              | - determine freshness          |
              | - identify source requirements|
              | - detect mixed requests        |
              +---------------+----------------+
                              |
                    Validated route decision
                    /                       \
          BUSINESS EXECUTION          INFORMATION / ANALYTICS
                  |                            |
        Intent & Scope Resolver           Query Planner
                  |                            |
        Capability Registry           Data Source & Tool Registry
                  |                            |
        Dynamic Graph Planner          Query Plan Validator
                  |                            |
        Task Graph Runtime              Query Runtime
                  |                            |
        Domain Task Executors           Source Executors
                  |                       /  |  |  \
        Existing T4 Backend            Web API RAG SQL Documents
                  \                           /
                   +-----------+-------------+
                               |
                    Result & Artifact Composer
                               |
                              USER
```

## 4. Request Understanding & Routing

This is a distinct architectural responsibility above the existing
business Intent & Scope Resolver.

### Responsibilities

The router determines:

-   What outcome the user wants.
-   Whether the request is an action, information query, analysis, or
    combination.
-   Relevant business domain and target.
-   Whether current/live information is required.
-   Which registered capabilities or data sources may be relevant.
-   Whether the request has explicit scope boundaries.
-   Whether clarification is necessary before routing.

The router does not execute payroll operations, generate SQL, search the
web, or retrieve RAG chunks. It returns a validated route decision.

### Route categories

  ------------------------------------------------------------------------
  Route                    Description             Example
  ------------------------ ----------------------- -----------------------
  `business_execution`     Execute a registered    Run payroll
                           operation/workflow      

  `web_research`           Public information      Latest CRA publication
                           retrieval               

  `external_data`          Live/near-live API data Toronto weather

  `internal_knowledge`     Search internal         Engineering cost
                           documents               

  `structured_analytics`   Query structured        2024.12 payroll expense
                           business data           

  `document_analysis`      Analyze supplied        Analyze this contract
                           documents               

  `general_reasoning`      Explain or reason       Explain CPP
                           without specialized     
                           retrieval               

  `hybrid`                 Coordinate multiple     Compare payroll expense
                           routes                  with CRA guidance
  ------------------------------------------------------------------------

### Route decision contract

``` ts
type RouteKind =
  | "business_execution" | "web_research" | "external_data"
  | "internal_knowledge" | "structured_analytics"
  | "document_analysis" | "general_reasoning" | "hybrid";

interface RouteDecision {
  requestId: string;
  normalizedRequest: string;
  route: RouteKind;
  domain?: string;
  target?: Record<string, unknown>;
  capabilityIds?: string[];
  sourceIds?: string[];
  subRequests?: Array<{
    id: string;
    route: Exclude<RouteKind, "hybrid">;
    objective: string;
    dependsOn: string[];
  }>;
  freshness: "realtime" | "recent" | "historical" | "not_applicable";
  clarificationRequired: boolean;
  clarification?: string;
  confidence: number;
}
```

### Routing examples

  -----------------------------------------------------------------------
  User request            Route                   Extracted intent
  ----------------------- ----------------------- -----------------------
  Run payroll for current Business execution      `payroll.run`, current
  period                                          period

  Generate T4 slips for   Business execution      `tax.t4.generate`, tax
  2026                                            year 2026

  Toronto weather         External data           Toronto, realtime

  CRA latest publication  Web research            Official CRA/Government
                                                  sources, recent

  Engineering cost        Internal knowledge or   Engineering cost topic
                          clarification           

  2024.12 payroll expense Structured analytics    `payroll_expense`,
                                                  2024-12

  Compare payroll expense Hybrid                  SQL analytics + CRA web
  with latest CRA                                 research
  guidance                                        
  -----------------------------------------------------------------------

Routing rules: - Choose the narrowest route that satisfies the
request. - Missing optional filters should not prevent useful
retrieval. - Clarify when ambiguity materially changes the route,
metric, target, or side effect. - A business request must not be reduced
to a read-only answer if the user asked for an operation. - An
information request must not start a business workflow.

## 5. Business execution path

This retains the Autonomous Intent-Driven Progressive Execution
Platform.

Components:

1.  **Intent & Scope Resolver** --- resolves
    operation/workflow/end-to-end scope, target, capability, inclusions,
    and exclusions.
2.  **Capability Registry** --- describes executable business
    capabilities, tasks, dependencies, schemas, and completion criteria.
3.  **Dynamic Graph Planner** --- builds/revises a task DAG within the
    selected capability boundary.
4.  **Task Graph Runtime** --- persists and schedules tasks,
    dependencies, retries, leases, and resumptions.
5.  **Shared Blackboard** --- stores facts, assumptions, placeholders,
    missing inputs, outputs, and provenance.
6.  **Event Processor** --- reacts to uploads, answers, task completion,
    and changed facts.
7.  **Domain Executors** --- invoke existing T4 backend services through
    typed adapters.
8.  **Artifact Service** --- stores versioned outputs and input lineage.

### Scope semantics

-   `operation`: one bounded action.
-   `workflow`: one named business process.
-   `end_to_end`: explicitly requested broad outcome.

A capability may reuse another capability's data or service as a
dependency without starting that workflow. T4 generation can retrieve
annual payroll history and employee data; it must not start payroll or
CRA remittance.

### Progressive execution

-   Execute currently runnable tasks immediately.
-   Record missing values and create input requests.
-   A waiting task must not block independent graph branches.
-   Use assumptions only when capability policy explicitly permits them.
-   Recompute only tasks and artifacts affected by changed inputs.
-   Preserve successful unrelated work.

## 6. Information and analytics path

### Query Planner

Converts a question into a validated source-specific plan:

-   Identify entities, metrics, dimensions, filters, and period.
-   Determine freshness and evidence requirements.
-   Select registered sources.
-   Identify parallelizable subqueries.
-   Define expected output schemas.
-   Detect material ambiguity or missing parameters.

It does not execute arbitrary tools or SQL itself.

### Data Source & Tool Registry

This is separate from the Capability Registry.

-   Capability Registry: what business outcomes T4 can execute.
-   Data Source Registry: what information T4 can retrieve or query.

Example:

``` yaml
sources:
  cra_publications:
    kind: web_search
    domains: [canada.ca]
    freshness: recent
    executor: web.research

  weather:
    kind: external_api
    freshness: realtime
    executor: weather.lookup

  engineering_knowledge:
    kind: rag
    collection: engineering_documents
    retrieval: hybrid
    tenant_scoped: true
    executor: rag.search

  payroll_analytics:
    kind: sql
    semantic_model: payroll_analytics
    access: read_only
    tenant_scoped: true
    executor: analytics.query
```

Each source definition includes source ID/version, type/provider,
input/output schemas, freshness, authorization, tenant scope,
sensitivity, citation behavior, timeout, rate limit, and caching policy.

### Source executors

  Executor            Purpose
  ------------------- ----------------------------------------------
  Web Research        Public web search and page retrieval
  External API        Weather and other live data
  RAG                 Internal document and knowledge retrieval
  SQL Analytics       Approved semantic models and structured data
  Document            File parsing and analysis
  General Reasoning   Reasoning when retrieval is unnecessary

### SQL analytics

Do not allow unrestricted LLM-generated SQL against the production
database.

Use a semantic layer defining: - Approved metrics and their business
definitions. - Dimensions and permitted filters. - Valid joins and
aggregation rules. - Tenant-scoping and permissions. - Query limits and
cost controls.

The LLM returns a typed analytical query. A deterministic compiler
converts it to parameterized SQL, validates it, applies tenant
predicates, and runs it read-only against approved reporting data.

### RAG

Use RAG for unstructured internal knowledge: 1. Select an authorized
collection. 2. Apply tenant/document ACL filters. 3. Retrieve lexical
and semantic candidates. 4. Optionally rerank. 5. Synthesize from
retrieved evidence. 6. Return document references and citations.

Do not use RAG as a substitute for SQL when exact financial totals are
required.

### Web and live APIs

-   Prefer authoritative sources for regulatory questions.
-   Preserve publication date, retrieval time, and URL.
-   Live API outputs include observation timestamp and units.
-   Cached values must be labelled with their observation time.
-   Prefer official CRA/Government of Canada sources for CRA research.

## 7. Hybrid requests

Example: "Compare our December 2024 payroll expenses with the latest CRA
payroll guidance."

``` text
Hybrid query
  +-- SQL analytics: payroll_expense, period=2024-12
  +-- Web research: latest relevant CRA guidance
          |
   Normalize evidence
          |
   Compare and synthesize
          |
   Answer with metric definition, period, and CRA citations
```

Rules: - Run independent branches concurrently. - Normalize results into
typed evidence. - Preserve each source's provenance. - Do not combine
incompatible units, periods, or definitions without explanation. - If
one branch fails, return available partial results and identify missing
evidence. - Never turn a hybrid information request into a business
workflow.

The query runtime may reuse DAG scheduling libraries, but it has
query-session state and lifecycle. A simple weather lookup should not
create a durable payroll-style execution.

## 8. Result & Artifact Composer

Provides one consistent result experience: - Direct answers, tables, and
charts. - Web and RAG citations. - SQL metric definitions, filters, and
periods. - Live-data timestamps and units. - Business execution progress
and artifacts. - Assumptions, placeholders, and partial-result
limitations.

It must distinguish retrieved facts, calculated values, assumptions, and
generated outputs.

## 9. State boundaries

  -----------------------------------------------------------------------
  Store                   Purpose                 Lifetime
  ----------------------- ----------------------- -----------------------
  Request Store           User request, route,    Request history
                          status, result          
                          reference               

  Business Execution      Graph, tasks, inputs,   Long-running
  Store                   retries, artifacts      

  Blackboard              Versioned execution     Execution + audit
                          facts and provenance    retention

  Query Session Store     Query plan, step state, Short-lived or retained
                          evidence, partial       history
                          results                 

  Knowledge Index         Internal documents and  Persistent
                          embeddings              

  Capability Registry     Business capability     Versioned/persistent
                          definitions             

  Data Source Registry    Source contracts and    Versioned/persistent
                          access rules            
  -----------------------------------------------------------------------

Unify identity and provenance formats, not every state model.

## 10. Security and governance

-   Enforce tenant and user authorization at API, runtime, executor, and
    data-source layers.
-   Apply SQL tenant filters deterministically.
-   Use read-only credentials and approved semantic models.
-   Apply document-level ACLs in RAG.
-   Restrict web domains where appropriate.
-   Minimize sensitive payroll data sent to models.
-   Redact SINs, bank details, and account numbers from logs.
-   Treat model outputs, files, retrieved documents, and web pages as
    untrusted.
-   Audit queries, source access, scope changes, business side effects,
    and artifacts.
-   The LLM is never the authority for permissions or tenant boundaries.

## 11. Recommended technology approach

Use the existing T4 stack where practical.

  -----------------------------------------------------------------------
  Concern                             Initial approach
  ----------------------------------- -----------------------------------
  Request routing                     One structured-output LLM router

  Business intent/scope               Dedicated resolver

  Business planning                   One LLM graph planner +
                                      deterministic validation

  Business runtime                    PostgreSQL-backed runtime
                                      initially; evaluate Temporal

  Query planning                      Structured-output LLM planner

  Web research                        Existing web search/retrieval
                                      service

  External data                       Registered API adapters

  RAG                                 Existing/selected retrieval stack

  SQL                                 Semantic model + deterministic
                                      query compiler

  Persistence                         PostgreSQL

  File storage                        Existing object storage

  UI updates                          SSE or existing real-time mechanism
  -----------------------------------------------------------------------

Do not begin with a swarm of agents. Start with one router, one business
resolver/planner, one query planner, and deterministic executors.

## 12. Build sequence

1.  **Request routing:** request envelope, route schema, router,
    evaluation set, connect business and one external-data route.
2.  **Business runtime:** durable tasks, leases, retries, blackboard,
    progressive inputs, capability registry, one complete workflow.
3.  **Source registry/query runtime:** source contracts, query planner,
    query-session persistence, web and API executors.
4.  **RAG and SQL:** authorized knowledge collections, semantic
    analytics model, SQL compiler, read-only execution.
5.  **Hybrid requests:** composite plans, parallel retrieval, evidence
    normalization, partial results.
6.  **Production hardening:** tenant isolation, load tests, source
    quality/freshness, LLM evaluation, monitoring, audit.

## 13. Architecture decisions

1.  Add a distinct Request Understanding & Routing layer; do not merge
    it into the business Intent & Scope Resolver.
2.  Keep business execution as one downstream route.
3.  Add a separate Query Planner and Query Runtime.
4.  Keep Capability Registry and Data Source Registry separate.
5.  Use hybrid query plans for multi-source information requests.
6.  Use a semantic layer for SQL.
7.  Use SQL for structured facts, RAG for internal documents, web
    research for public information, and APIs for live data.
8.  Unify the user experience and provenance, not every internal
    runtime.

The result is a unified natural-language work interface with specialized
processing paths---not a chatbot tied to one workflow engine.
