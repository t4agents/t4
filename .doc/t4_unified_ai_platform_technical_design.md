# T4 Unified AI Platform --- Technical Design

**Version:** 2.0\
**Status:** Implementation design

## 1. Purpose and system boundary

This document defines implementation contracts for a unified
natural-language platform with two specialized processing domains:

-   **Business execution:** durable, capability-driven operations and
    workflows.
-   **Information and analytics:** web/API/RAG/SQL/document retrieval
    and analysis.

The platform reuses the existing T4 backend. LLMs classify and plan;
deterministic services authorize, query, calculate, execute, and
persist.

## 2. Request lifecycle

``` text
POST /api/requests
       |
Persist request envelope
       |
Request Understanding & Routing
       |
Validate route decision against registries and permissions
       |
       +----------------------------+
       |                            |
business_execution            information / analytics
       |                            |
Intent & Scope Resolver          Query Planner
       |                            |
Capability Registry            Data Source Registry
       |                            |
Dynamic Graph Planner           Query Plan Validator
       |                            |
Business Task Runtime           Query Runtime
       |                            |
Domain Executors                Source Executors
       |                            |
Existing T4 Services            Web / API / RAG / SQL / Files
       +-------------+--------------+
                     |
            Result & Artifact Composer
                     |
                   Client
```

Simple lookups may execute synchronously. Long-running business
workflows and multi-source queries persist state and stream progress.

## 3. Common request contract

``` ts
type RequestStatus =
  | "received" | "routing" | "planning" | "running"
  | "waiting_for_input" | "composing"
  | "completed" | "completed_with_issues" | "failed" | "cancelled";

interface UserRequest {
  id: string;
  tenantId: string;
  userId: string;
  rawText: string;
  attachmentRefs: string[];
  status: RequestStatus;
  routeDecision?: RouteDecision;
  resultRef?: string;
  createdAt: string;
  updatedAt: string;
}

type RouteKind =
  | "business_execution" | "web_research" | "external_data"
  | "internal_knowledge" | "structured_analytics"
  | "document_analysis" | "general_reasoning" | "hybrid";

interface RouteDecision {
  route: RouteKind;
  normalizedRequest: string;
  domain?: string;
  target?: Record<string, unknown>;
  capabilityIds?: string[];
  sourceIds?: string[];
  freshness: "realtime" | "recent" | "historical" | "not_applicable";
  subRequests?: QuerySubRequest[];
  clarificationRequired: boolean;
  clarification?: string;
  confidence: number;
}

interface QuerySubRequest {
  id: string;
  route: Exclude<RouteKind, "business_execution" | "hybrid">;
  objective: string;
  sourceIds: string[];
  dependsOn: string[];
  expectedOutputSchema: string;
}
```

The route decision is a model proposal, not an authorization decision.
The server validates every capability/source ID and checks access
independently.

## 4. Request Router

### Inputs

-   User text and relevant conversation context.
-   Attachment metadata.
-   Authenticated tenant/user context.
-   Concise route, capability, and source catalogs.
-   Relevant UI context, such as selected employee or current page.

### Output

A schema-constrained `RouteDecision`.

### Rules

-   Choose the narrowest route that satisfies the request.
-   Extract targets, periods, metrics, and freshness where clear.
-   Select only registered IDs.
-   Preserve explicit scope and exclusions.
-   Do not generate SQL or execute tools.
-   Do not authorize access.
-   Do not invent source availability.
-   Clarify only when ambiguity materially changes route, target,
    metric, or side effect.
-   If a business action is clear but inputs are missing, route it and
    let the business runtime collect them.
-   Never route a question such as weather or latest CRA guidance into a
    payroll business workflow.

### Routing evaluation examples

  -------------------------------------------------------------------------
  Request                 Expected route          Parameters
  ----------------------- ----------------------- -------------------------
  Run payroll for current Business execution      `payroll.run`, current
  period                                          period

  Generate T4 slips for   Business execution      `tax.t4.generate`,
  2026                                            tax_year=2026

  Toronto weather         External data           location=Toronto,
                                                  realtime

  CRA latest publication  Web research            official sources, recent

  Engineering cost        Internal knowledge or   engineering topic
                          clarify                 

  2024.12 payroll expense Structured analytics    metric=payroll_expense,
                                                  period=2024-12

  Compare payroll expense Hybrid                  SQL + web
  with latest CRA                                 
  guidance                                        
  -------------------------------------------------------------------------

## 5. Business execution domain

### 5.1 Execution model

``` ts
type ExecutionScope = "operation" | "workflow" | "end_to_end";

interface Execution {
  id: string;
  requestId: string;
  tenantId: string;
  requestedBy: string;
  capabilityId: string;
  capabilityVersion: number;
  scope: ExecutionScope;
  target: Record<string, unknown>;
  status: string;
  currentGraphVersion: number;
  createdAt: string;
  updatedAt: string;
}
```

### 5.2 Capability Registry

A capability definition declares: - Stable ID/version and description. -
Kind: operation, workflow, or end-to-end. - Intent examples and target
schema. - Allowed/default scope. - Task templates and dependency
edges. - Executor IDs. - Input/output schemas and bindings. - Supported
modes: full, partial, preview. - Assumption policies. - Completion
criteria and artifact types.

Example:

``` yaml
id: tax.t4.generate
version: 1
kind: workflow
target_schema:
  type: object
  properties:
    tax_year: { type: integer }
  required: [tax_year]
tasks:
  - id: retrieve_employee_population
    executor: employee.list
    depends_on: []
  - id: retrieve_annual_payroll_history
    executor: payroll.history.read
    depends_on: [retrieve_employee_population]
  - id: calculate_t4_values
    executor: tax.t4.calculate
    depends_on: [retrieve_annual_payroll_history]
  - id: prepare_t4_artifacts
    executor: tax.t4.prepare
    depends_on: [calculate_t4_values]
completion:
  required_tasks: [prepare_t4_artifacts]
```

Registry validation checks schemas, executor existence, dependencies,
cycles, bindings, and completion-task references.

### 5.3 Scope invariants

-   T4 generation may retrieve annual payroll history and employee data.
-   It must not initiate a payroll run or CRA remittance.
-   Employee import must not trigger payroll.
-   Explicit additional work is a new scoped capability or linked
    execution.
-   Reusable services/tasks do not implicitly create top-level
    workflows.

### 5.4 Task contract and states

``` ts
type TaskStatus =
  | "pending" | "ready" | "running" | "waiting_for_input"
  | "retry_scheduled" | "succeeded" | "failed"
  | "skipped" | "cancelled" | "stale";

interface Task {
  id: string;
  executionId: string;
  graphVersion: number;
  capabilityTaskId: string;
  executorId: string;
  dependencies: string[];
  status: TaskStatus;
  executionMode?: "full" | "partial" | "preview";
  inputBindings: Record<string, InputBinding>;
  outputRefs: string[];
  unresolvedInputKeys: string[];
  attempt: number;
  maxAttempts: number;
  idempotencyKey: string;
  leaseOwner?: string;
  leaseExpiresAt?: string;
}
```

Task lifecycle:

``` text
pending -> ready -> running -> succeeded
                    |   |
                    |   +-> failed
                    +----> waiting_for_input
                    +----> retry_scheduled -> ready

succeeded -> stale -> ready
```

### 5.5 Runtime

The business runtime must implement:

-   Durable task persistence.
-   Dependency evaluation.
-   Atomic task claims and worker leases.
-   Idempotency and deduplication.
-   Bounded retries with exponential backoff and jitter.
-   Cancellation and worker recovery.
-   Graph versioning and reconciliation.
-   Task-level and execution-level status aggregation.

A task is runnable only when dependencies succeeded or are satisfied by
reusable current outputs, required inputs are available, and no valid
lease exists.

A task waiting for input must not block independent branches.

### 5.6 Blackboard

``` ts
interface BlackboardEntry {
  id: string;
  executionId: string;
  tenantId: string;
  key: string;
  value?: unknown;
  valueType: string;
  state: "known" | "assumed" | "placeholder" | "missing" | "validated";
  provenance: {
    sourceType: "database" | "user" | "upload" | "task" | "assumption";
    sourceId?: string;
    taskId?: string;
    description?: string;
  };
  createdAt: string;
  supersededAt?: string;
}
```

Store versioned entries, not one mutable unversioned JSON blob. When a
value changes, invalidate only dependent tasks/artifacts. Assumptions
must be defined by capability policy and visibly identified.

### 5.7 Executor contract

``` ts
interface TaskExecutor<I, O> {
  executorId: string;
  inputSchema: object;
  outputSchema: object;
  execute(input: I, context: {
    tenantId: string;
    executionId: string;
    taskId: string;
    idempotencyKey: string;
    mode: "full" | "partial" | "preview";
  }): Promise<
    | { status: "succeeded"; output: O; artifacts?: ArtifactDraft[] }
    | { status: "partial"; output: O; missingInputs: MissingInput[] }
    | { status: "waiting_for_input"; missingInputs: MissingInput[] }
    | { status: "failed"; error: TaskError }
  >;
}
```

Executors are narrow deterministic operations. They call existing
backend services through adapters, validate inputs/outputs, and return
structured missing-input results. They do not plan or ask the user
questions directly.

## 6. Data Source & Tool Registry

This registry is independent of the Capability Registry.

``` ts
interface DataSourceDefinition {
  id: string;
  version: number;
  kind: "web_search" | "external_api" | "rag" | "sql" | "document";
  description: string;
  inputSchema: object;
  outputSchema: string;
  freshness: "realtime" | "recent" | "historical" | "static";
  authorizationPolicy: string;
  tenantScoped: boolean;
  dataClassification: string;
  citationMode: "url" | "document" | "record" | "provider" | "none";
  executorId: string;
  timeoutMs: number;
  cacheTtlSeconds?: number;
}
```

Example:

``` yaml
sources:
  cra_publications:
    kind: web_search
    domains: [canada.ca]
    freshness: recent
    executor: web.research
    citation_mode: url

  weather:
    kind: external_api
    freshness: realtime
    executor: weather.lookup
    citation_mode: provider

  engineering_knowledge:
    kind: rag
    collection: engineering_documents
    retrieval: hybrid
    tenant_scoped: true
    executor: rag.search
    citation_mode: document

  payroll_analytics:
    kind: sql
    semantic_model: payroll_analytics
    access: read_only
    tenant_scoped: true
    executor: analytics.query
    citation_mode: record
```

At deployment, validate source schemas, executor existence, access
policy, tenant rules, output schemas, freshness, and citation behavior.
Reject model references to unregistered sources.

## 7. Query Planner and Query Runtime

### 7.1 Query plan

``` ts
interface QueryPlan {
  id: string;
  requestId: string;
  version: number;
  objective: string;
  steps: QueryStep[];
  composition: {
    strategy: "single_answer" | "merge" | "compare" | "summarize";
    requiredEvidence: string[];
  };
}

interface QueryStep {
  id: string;
  sourceId: string;
  executorId: string;
  objective: string;
  dependsOn: string[];
  input: Record<string, unknown>;
  outputSchema: string;
  status: "pending" | "running" | "succeeded" | "partial" | "failed";
}
```

The planner extracts metrics, dimensions, entities, periods, filters,
freshness, sources, dependencies, and expected evidence.

It may not: - Select unknown sources or executors. - Generate executable
SQL. - Invent metric definitions. - Bypass permissions. - Use stale
cached data when realtime freshness is required.

The validator checks source registration, schemas, dependencies, cycles,
authorization, limits, and expected output types.

### 7.2 Web research executor

Input:

``` ts
interface WebResearchInput {
  query: string;
  domains?: string[];
  recencyDays?: number;
  maxResults: number;
}
```

Output records title, URL, snippet, publication date, retrieval time,
and source domain.

Prefer authoritative sources for regulatory information. Preserve dates
and URLs. Cite claims based on retrieved pages. Treat page content as
untrusted data.

### 7.3 External API executor

Return value, units, entity/location, observation timestamp,
provider/source ID, and limitations. Never label cached data as current
without its timestamp.

### 7.4 RAG executor

1.  Resolve authorized collection.
2.  Apply tenant/document ACL filters.
3.  Retrieve lexical and semantic candidates.
4.  Optionally rerank.
5.  Return passages with document IDs and page/section locations.
6.  Synthesize only from retrieved evidence.

Use RAG for internal documents, not exact financial totals stored in
relational tables.

### 7.5 SQL analytics executor

The model returns a typed analytical request, never raw SQL.

``` ts
interface AnalyticsQuery {
  metricIds: string[];
  dimensions: string[];
  filters: Array<{
    fieldId: string;
    operator: "eq" | "in" | "gte" | "lte" | "between";
    value: unknown;
  }>;
  period?: {
    start: string;
    endExclusive: string;
    grain: "day" | "month" | "quarter" | "year";
  };
  sort?: Array<{ fieldId: string; direction: "asc" | "desc" }>;
  limit: number;
}
```

Semantic model example:

``` yaml
metrics:
  payroll_expense:
    label: Payroll expense
    description: Approved accounting definition of payroll expense.
    expression: approved_payroll_expense_expression
    default_aggregation: sum
    allowed_dimensions: [month, department, employee_type]
    allowed_filters: [pay_date, department_id, employee_type]
```

A deterministic compiler maps approved IDs to SQL expressions and joins.
It must: - Apply tenant predicates server-side. - Use parameterized
values. - Use read-only credentials. - Enforce row, time, and query-cost
limits. - Reject unknown fields, joins, and expressions. - Log query
metadata without sensitive values. - Return the metric definition and
exact period.

Prefer a reporting replica or warehouse over the transactional payroll
database.

### 7.6 Document analysis executor

Use existing file scanning, approved file type/size limits, extraction,
and structured outputs with page/sheet/section references. Treat
extracted content as untrusted.

## 8. Hybrid query orchestration

Example request: "Compare our December 2024 payroll expense with the
latest CRA payroll guidance."

``` text
Hybrid query
  +-- SQL step: payroll_expense, period=2024-12
  +-- Web step: latest relevant CRA guidance
           |
    Normalize evidence
           |
    Compare and synthesize
           |
    Answer with metric definition, period, and CRA citations
```

Run independent branches concurrently. Normalize results before
synthesis. Preserve source provenance, units, periods, and metric
definitions. Do not infer causation from correlation. If a branch fails,
return the available partial result and identify missing evidence.

The query runtime may reuse DAG scheduling code but stores
query-specific plans, step states, attempts, evidence, and results.
Simple lookups should not require a durable business execution.

## 9. Evidence and result contracts

``` ts
interface EvidenceItem {
  id: string;
  requestId: string;
  sourceId: string;
  evidenceType: "document_passage" | "web_page" | "table" | "api_observation" | "calculation";
  contentRef?: string;
  structuredValue?: unknown;
  citation: {
    label: string;
    uri?: string;
    documentId?: string;
    location?: string;
  };
  observedAt?: string;
  retrievedAt: string;
}

interface RequestResult {
  requestId: string;
  status: "completed" | "completed_with_issues" | "failed";
  answer?: string;
  tables?: Array<{ title?: string; columns: string[]; rows: unknown[][] }>;
  artifactRefs?: string[];
  evidenceRefs?: string[];
  executionRef?: string;
  querySessionRef?: string;
  limitations?: string[];
  completedAt: string;
}
```

The composer presents: - Direct answers and structured tables. -
Citations and source timestamps. - SQL metric definitions, filters, and
periods. - Business progress and versioned artifacts. - Assumptions,
placeholders, and partial-result limitations.

It must not claim facts absent from validated outputs/evidence.

## 10. Persistence model

Shared:

``` text
user_requests
route_decisions
request_results
source_registry_versions
capability_registry_versions
audit_events
```

Business:

``` text
executions
execution_graph_versions
execution_tasks
task_dependencies
task_attempts
blackboard_entries
input_requests
artifacts
execution_events
event_outbox
event_inbox
```

Query:

``` text
query_sessions
query_plan_versions
query_steps
query_step_attempts
evidence_items
query_results
```

Use PostgreSQL for metadata and state; object storage for large files
and artifact content. Tenant-scope tenant-owned rows. Keep status, IDs,
versions, and relationships typed; use JSONB for flexible payloads. Add
idempotency constraints and optimistic concurrency.

## 11. API design

### Create request

`POST /api/requests`

``` json
{ "text": "2024.12 payroll expense" }
```

Response:

``` json
{ "requestId": "req_123", "status": "routing" }
```

### Get request

`GET /api/requests/{requestId}`

Returns route, status, progress, business execution or query session
reference, input requests, result, and evidence.

### Submit input/clarification

`POST /api/requests/{requestId}/inputs`

Business answers update the matching input request. Query clarifications
update parameters and create a new query-plan version.

### Upload file

`POST /api/requests/{requestId}/files`

Use existing file storage and scanning. Emit an attachment event;
re-route only if file content changes the interpretation.

### Live events

`GET /api/requests/{requestId}/events`

Use SSE or existing real-time infrastructure. Events include
`request.routed`, `execution.started`, `task.succeeded`,
`task.waiting_for_input`, `query.step.started`, `evidence.retrieved`,
`artifact.created`, and `request.completed`.

## 12. Security and governance

-   Derive tenant/user identity from authenticated server context.
-   Authorize every capability, executor, and source independently.
-   Enforce SQL tenant predicates in deterministic infrastructure.
-   Use read-only analytics credentials and approved semantic models.
-   Apply document ACL filters in RAG.
-   Restrict web domains where required.
-   Minimize sensitive payroll data sent to models.
-   Redact SINs, bank details, and payroll account numbers from logs.
-   Treat model outputs, files, web pages, and retrieved documents as
    untrusted.
-   Audit source access, queries, scope changes, side effects, and
    artifacts.
-   The LLM cannot grant permissions or widen data access.

## 13. Observability

Propagate: `tenant_id`, `user_id`, `request_id`, `route`,
`execution_id`, `query_session_id`, `plan_version`, `task_or_step_id`,
`attempt`, `source_id`, `trace_id`.

Track: - Route distribution and accuracy. - Router latency and
clarification rate. - Business graph size, planning latency, task
duration, retries. - Query plan size and source selection. - Source
latency, errors, and freshness. - SQL query cost and rejection rate. -
RAG retrieval quality. - Partial-result frequency. - Open input
requests. - Artifact staleness and recomputation. - LLM cost and latency
by stage.

Do not log raw payroll values, full employee records, or complete
retrieved documents.

## 14. Testing

### Routing tests

-   T4 generation -\> business execution only.
-   Payroll run -\> business execution.
-   Toronto weather -\> external data.
-   Latest CRA publication -\> web research.
-   Engineering cost -\> internal knowledge or focused clarification.
-   2024.12 payroll expense -\> structured analytics.
-   Payroll expense vs CRA guidance -\> hybrid.

Negative invariants: - T4 generation must not start payroll or
remittance. - Weather must not create a business execution. - Analytics
must not mutate payroll records. - CRA research must not trigger
remittance. - Exact totals must use structured data, not RAG alone.

### Business runtime tests

-   Independent tasks execute concurrently.
-   Dependencies gate only dependent tasks.
-   Missing input does not block unrelated tasks.
-   Duplicate events do not duplicate side effects.
-   Expired leases recover.
-   Retries distinguish transient/permanent errors.
-   Replanning preserves unchanged work.
-   Changed facts invalidate only dependent artifacts.

### Query tests

-   Unknown/unauthorized sources rejected.
-   Cyclic plans rejected.
-   Unknown metrics/dimensions rejected.
-   Tenant predicates always applied.
-   SQL values parameterized and read-only.
-   RAG ACLs enforced.
-   Web citations preserve URL/date.
-   Realtime requests reject stale cache.
-   Failed hybrid branch preserves successful evidence.

## 15. Suggested repository structure

``` text
src/
  requests/
    api/
    domain/
    routing/
    results/
  business-execution/
    intent/
    capabilities/registry/
    capabilities/definitions/
    planner/
    runtime/
    blackboard/
    inputs/
    artifacts/
    events/
    executors/
    adapters/
  information/
    planner/
    runtime/
    sources/registry/
    sources/web/
    sources/external-api/
    sources/rag/
    sources/sql/
    sources/documents/
    evidence/
  shared/
    auth/
    tenancy/
    llm/
    schemas/
    events/
    observability/
    storage/
```

Adapt to the current T4 repository and language rather than rewriting
the codebase to match this layout.

## 16. Implementation roadmap

### Phase 1 --- Request envelope and router

-   Add request persistence and route schema.
-   Implement structured-output router and validation.
-   Build route evaluation tests.
-   Connect business execution and one live API route.

Exit: one UI entry point correctly separates business actions from
information requests.

### Phase 2 --- Business execution runtime

-   Implement durable task persistence, DAG scheduler, leases, retries,
    idempotency.
-   Implement blackboard, input requests, event resume.
-   Implement capability registry and backend adapters.
-   Complete one business workflow.

Exit: a long-running workflow survives worker restarts and progresses
while collecting missing inputs.

### Phase 3 --- Query planning and source registry

-   Implement source registry and query-plan contracts.
-   Add query-session persistence.
-   Implement web and external API executors.
-   Add evidence normalization and citations.

Exit: public web and live API requests do not enter business execution.

### Phase 4 --- RAG and SQL analytics

-   Connect authorized knowledge collections.
-   Define semantic analytics models.
-   Implement typed query schema and deterministic SQL compiler.
-   Execute read-only queries against reporting data.

Exit: internal knowledge and exact structured metrics use the correct
retrieval mechanism.

### Phase 5 --- Hybrid requests

-   Implement composite query plans.
-   Run independent branches concurrently.
-   Normalize evidence and synthesize comparisons.
-   Support partial results.

Exit: multi-source questions combine SQL and web/RAG/API evidence
without starting unrelated business workflows.

### Phase 6 --- Production hardening

-   Tenant isolation, permissions, and audit tests.
-   Load/concurrency and recovery testing.
-   Source freshness/quality evaluation.
-   LLM routing/planning regression tests.
-   Cost controls, dashboards, and alerts.

## 17. Recommended first vertical slices

1.  **Toronto weather:** request envelope -\> router -\> weather source
    registry -\> API executor -\> composer.
2.  **2024.12 payroll expense:** semantic metric -\> typed analytics
    query -\> SQL compiler -\> read-only execution -\> table and metric
    explanation.
3.  **T4 generation:** resolver -\> capability -\> graph planner -\>
    durable runtime -\> progressive inputs -\> versioned artifacts.
4.  **Payroll expense vs CRA guidance:** hybrid plan -\> SQL and web
    branches -\> evidence normalization -\> comparison with citations.

## 18. Decisions to lock

1.  Common request envelope and route taxonomy.
2.  Separate business and query runtimes.
3.  Capability Registry separate from Data Source Registry.
4.  Source executor contracts and provenance model.
5.  SQL semantic layer and reporting database boundary.
6.  RAG collection and document ACL model.
7.  Query-session retention.
8.  Common result and event protocol.
9.  First vertical slice.
10. Existing backend adapter boundaries.

**Recommended initial stack:** one Request Router, one business Intent &
Scope Resolver, one business Graph Planner, one Query Planner, two
registries, PostgreSQL state, deterministic executors, and a common
Result Composer. Do not build a multi-agent swarm or merge query
planning into the business workflow planner.
