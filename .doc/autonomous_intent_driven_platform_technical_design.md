# Technical Design: Autonomous Intent-Driven Progressive Execution Platform

**Document status:** Implementation baseline\
**Version:** 1.0\
**Target system:** T4 payroll platform\
**Primary objective:** Turn user requests into scoped, durable
task-graph executions that make measurable progress while missing
information is collected asynchronously.

------------------------------------------------------------------------

## 1. Purpose and design goals

This document translates the Autonomous Intent-Driven Progressive
Execution Platform (AIPEP) architecture into an implementable system
design.

The platform sits above the existing payroll database and backend
services. It does not replace payroll domain logic. It coordinates
existing capabilities, determines which capabilities a request invokes,
constructs a task graph for the requested scope, executes independent
work concurrently, persists partial results, and replans when new
information arrives.

### 1.1 Core behavior

A user can request any supported unit of work, for example:

-   "Run payroll for the current pay period."
-   "Generate T4 slips for 2026."
-   "Prepare the CRA remittance for this period."
-   "Add this employee."
-   "Import these employees."
-   "Prepare an ROE for this employee."

The system must:

1.  Resolve the user's intent and explicit scope.
2.  Select the capability that owns that scope.
3.  Inspect existing system data and reusable outputs.
4.  Construct a task graph containing only work required for the
    requested scope.
5.  Execute all currently runnable tasks.
6.  Record missing inputs, assumptions, and placeholders without
    abandoning unrelated runnable work.
7.  Ask for missing information while other tasks continue.
8.  Re-evaluate and execute affected tasks when new information arrives.
9.  Produce versioned artifacts and a clear execution status.
10. Stop when the requested capability's completion criteria are met.

### 1.2 Non-goals

The initial implementation is not intended to:

-   Replace the existing payroll calculation engine.
-   Let an LLM directly perform payroll arithmetic or write arbitrary
    database records.
-   Turn every request into an end-to-end payroll lifecycle.
-   Require a multi-agent architecture.
-   Require a vector database.
-   Make a conversational assistant the primary execution model.
-   Build a general-purpose workflow designer for end users.

### 1.3 Architectural principle

> The user specifies the desired outcome and scope. The platform
> resolves the capability, constructs the required execution graph, and
> completes that scope while progressively handling missing information.

The runtime should maximize completed work, not maximize completed
questions.

------------------------------------------------------------------------

## 2. System context

### 2.1 Logical architecture

``` text
                         USER / UI
                            |
                     User Request / Event
                            |
                 +------------------------+
                 | Intent & Scope Resolver|
                 |          (LLM)         |
                 +-----------+------------+
                             |
                       Resolved Intent
                             |
                 +-----------v------------+
                 |   Capability Registry  |
                 |  definitions + schemas |
                 +-----------+------------+
                             |
                 +-----------v------------+
                 |  Dynamic Graph Planner |
                 |          (LLM)         |
                 +-----------+------------+
                             |
                        Task Graph
                             |
                 +-----------v------------+
                 |  Task Graph Runtime    |
                 | scheduling / state     |
                 | retries / dependencies |
                 +-----+-------------+----+
                       |             |
              +--------v---+   +-----v-----------+
              | Blackboard |   | Event Processor|
              | State Store|   | uploads/messages|
              +--------+---+   +-----+-----------+
                       |             |
                       +------+------+
                              |
                    Domain Task Executors
                              |
                  +-----------v-----------+
                  | Backend Adapters      |
                  | Existing T4 Services  |
                  +-----------+-----------+
                              |
                    Existing DB / Services
                              |
                      Artifacts / Results
```

### 2.2 Components and responsibilities

  ------------------------------------------------------------------------
  Component             Responsibility                                LLM?
  --------------------- --------------------- ----------------------------
  Intent & Scope        Classify request,                              Yes
  Resolver              target, capability,   
                        and scope boundaries  

  Capability Registry   Declare executable                              No
                        capabilities, tasks,  
                        dependencies,         
                        schemas, and          
                        completion rules      

  Dynamic Graph Planner Build and revise a                             Yes
                        task graph for the    
                        resolved request      

  Task Graph Runtime    Persist, schedule,                              No
                        execute, retry, and   
                        resume tasks          

  Blackboard            Store facts,                                    No
                        assumptions,          
                        unresolved inputs,    
                        artifacts, and        
                        provenance            

  Event Processor       Convert uploads,                                No
                        messages, and task    
                        events into state     
                        changes and           
                        replanning triggers   

  Domain Task Executors Perform bounded                          Mostly no
                        domain operations     
                        using typed inputs    
                        and outputs           

  Backend Adapters      Call existing payroll                           No
                        services and database 
                        APIs                  

  Progress/Artifact API Expose execution                                No
                        state and outputs to  
                        the UI                
  ------------------------------------------------------------------------

**Implementation rule:** LLM components decide and structure work.
Deterministic services perform domain operations and enforce data
contracts.

------------------------------------------------------------------------

## 3. Execution model

### 3.1 Execution scopes

Every user request resolves to one of three scopes:

  -----------------------------------------------------------------------
  Scope                   Meaning                 Example
  ----------------------- ----------------------- -----------------------
  `operation`             One bounded action      Create an employee
                                                  record

  `workflow`              A named business        Generate annual T4
                          process composed of     slips
                          operations              

  `end_to_end`            A deliberately broad    Complete the requested
                          outcome spanning        payroll cycle and its
                          multiple workflows      explicitly included
                                                  downstream work
  -----------------------------------------------------------------------

A request must not be expanded merely because adjacent capabilities
exist.

Examples:

-   `tax.t4.generate` may read annual payroll history and employee
    information as dependencies. It must not start a payroll run or CRA
    remittance.
-   `payroll.run` may inspect employees, retrieve time and earnings
    inputs, calculate payroll, and generate payslips if those are part
    of that capability's definition.
-   `employee.import` must not trigger a payroll run after importing
    records.
-   A user can explicitly expand an execution later. Expansion creates a
    new graph version or a linked execution with a recorded scope
    change.

### 3.2 Execution lifecycle

``` text
created
  -> resolving_intent
  -> planning
  -> running
  -> waiting_for_input <-> running
  -> completing
  -> completed

Terminal alternatives:
  failed
  cancelled
  completed_with_issues
```

`waiting_for_input` is an execution-level summary, not a global runtime
pause. Tasks that do not depend on the missing input continue to run.

An execution may be `running` while one or more tasks are
`waiting_for_input`. The API should expose task-level statuses so the UI
can explain the distinction.

### 3.3 Task lifecycle

``` text
pending
  -> ready
  -> running
  -> succeeded

Other transitions:
  ready/running -> waiting_for_input
  running -> retry_scheduled -> ready
  running -> failed
  pending/ready -> skipped
  pending/ready/running -> cancelled
  succeeded -> stale (when an upstream input changes)
  stale -> ready
```

Use explicit task statuses. Do not overload a single `is_complete`
boolean.

### 3.4 Partial execution

A task definition declares which inputs are required for each execution
mode:

-   `full`: all required inputs are known or validated.
-   `partial`: the task can produce a useful partial result with missing
    inputs represented explicitly.
-   `preview`: the task can calculate or prepare a provisional artifact
    using assumptions/placeholders.

Only capabilities that explicitly support partial or preview execution
may use those modes. A task executor must return the exact input state
and limitations associated with its output.

A task that cannot make progress should transition to
`waiting_for_input`, while independent tasks remain eligible for
scheduling.

------------------------------------------------------------------------

## 4. Core data model

Use PostgreSQL as the durable source of truth. The schemas below are
logical reference models; adapt names and types to the existing database
conventions.

### 4.1 Execution

``` ts
type ExecutionScope = "operation" | "workflow" | "end_to_end";

type ExecutionStatus =
  | "created"
  | "resolving_intent"
  | "planning"
  | "running"
  | "waiting_for_input"
  | "completing"
  | "completed"
  | "completed_with_issues"
  | "failed"
  | "cancelled";

interface Execution {
  id: string;
  tenantId: string;
  requestedBy: string;
  requestText: string;
  normalizedIntent?: string;
  capabilityId?: string;
  scope?: ExecutionScope;
  target?: Record<string, unknown>;
  status: ExecutionStatus;
  currentGraphVersion: number;
  parentExecutionId?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}
```

### 4.2 Task

``` ts
type TaskStatus =
  | "pending"
  | "ready"
  | "running"
  | "waiting_for_input"
  | "retry_scheduled"
  | "succeeded"
  | "failed"
  | "skipped"
  | "cancelled"
  | "stale";

type ExecutionMode = "full" | "partial" | "preview";

interface Task {
  id: string;
  executionId: string;
  graphVersion: number;
  capabilityTaskId: string;
  taskType: string;
  title: string;
  description?: string;
  dependencies: string[];
  status: TaskStatus;
  executionMode?: ExecutionMode;
  inputBindings: Record<string, InputBinding>;
  outputRefs: string[];
  unresolvedInputKeys: string[];
  attempt: number;
  maxAttempts: number;
  idempotencyKey: string;
  leaseOwner?: string;
  leaseExpiresAt?: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  error?: TaskError;
}

interface InputBinding {
  source: "blackboard_fact" | "task_output" | "literal" | "user_input";
  key?: string;
  taskId?: string;
  outputKey?: string;
  value?: unknown;
  required: boolean;
}

interface TaskError {
  code: string;
  message: string;
  retryable: boolean;
  details?: Record<string, unknown>;
}
```

### 4.3 Blackboard entries

Store blackboard values as individually versioned records rather than
one large mutable JSON document. This provides provenance, history, and
targeted invalidation.

``` ts
type ValueState =
  | "known"
  | "assumed"
  | "placeholder"
  | "missing"
  | "validated";

interface BlackboardEntry {
  id: string;
  executionId: string;
  tenantId: string;
  key: string;
  value?: unknown;
  valueType: string;
  state: ValueState;
  provenance: {
    sourceType: "database" | "user" | "upload" | "task" | "assumption";
    sourceId?: string;
    taskId?: string;
    description?: string;
  };
  confidence?: number;
  validFrom: string;
  supersededAt?: string;
  createdAt: string;
  createdBy: string;
}
```

Use a stable key convention, for example:

``` text
company.payroll_account_number
company.pay_frequency
employee.123.first_name
employee.123.sin
pay_period.current.start_date
pay_period.current.end_date
payroll.2026-12-01.gross_total
```

Do not put sensitive values in logs or LLM prompts unless they are
strictly required. Prefer opaque references and scoped data retrieval.

### 4.4 Artifacts

Artifacts are durable outputs generated by tasks.

``` ts
interface Artifact {
  id: string;
  tenantId: string;
  executionId: string;
  taskId: string;
  artifactType: string;
  name: string;
  version: number;
  status: "provisional" | "current" | "superseded" | "failed";
  storageRef?: string;
  structuredData?: Record<string, unknown>;
  inputSnapshot: Record<string, string>; // blackboard key -> entry ID
  createdAt: string;
  supersededAt?: string;
}
```

Examples include a payroll preview, a T4 draft set, an import validation
report, a remittance worksheet, and an ROE draft.

An artifact records the exact input versions used to create it. If one
of those inputs changes, the runtime can identify affected artifacts and
mark them stale.

### 4.5 Input requests

``` ts
interface InputRequest {
  id: string;
  executionId: string;
  taskId?: string;
  key: string;
  prompt: string;
  inputType: "text" | "number" | "date" | "choice" | "file" | "record";
  required: boolean;
  status: "open" | "answered" | "dismissed" | "superseded";
  choices?: Array<{ label: string; value: string }>;
  createdAt: string;
  answeredAt?: string;
}
```

Input requests are not execution blockers by themselves. A task is
blocked only if its own required inputs are unavailable.

------------------------------------------------------------------------

## 5. Capability Registry

The registry is the contract between the planner and the executable
platform. The LLM must select from registered capabilities; it must not
invent backend functions or task types.

### 5.1 Capability definition

Store capability definitions as version-controlled YAML or JSON
initially. A database-backed registry can be introduced later if runtime
editing is required.

``` yaml
id: tax.t4.generate
version: 1
kind: workflow
description: Prepare T4 slips for a specified tax year.
intents:
  - generate t4 slips
  - prepare t4s
  - create annual tax slips
scope:
  allowed: [workflow]
  default: workflow
target_schema:
  type: object
  properties:
    tax_year:
      type: integer
    employee_ids:
      type: array
      items: { type: string }
  required: [tax_year]
tasks:
  - id: retrieve_employee_population
    executor: employee.list
    depends_on: []
    inputs:
      tenant_id: { from: context.tenant_id, required: true }
    outputs:
      employee_ids: { type: array }
    execution_modes: [full]

  - id: retrieve_annual_payroll_history
    executor: payroll.history.read
    depends_on: [retrieve_employee_population]
    inputs:
      tax_year: { from: target.tax_year, required: true }
      employee_ids: { from: task.retrieve_employee_population.employee_ids, required: true }
    outputs:
      payroll_history_ref: { type: reference }
    execution_modes: [full]

  - id: calculate_t4_values
    executor: tax.t4.calculate
    depends_on: [retrieve_annual_payroll_history]
    inputs:
      tax_year: { from: target.tax_year, required: true }
      payroll_history_ref: { from: task.retrieve_annual_payroll_history.payroll_history_ref, required: true }
    outputs:
      t4_calculation_ref: { type: reference }
    execution_modes: [full]

  - id: prepare_t4_artifacts
    executor: tax.t4.prepare
    depends_on: [calculate_t4_values]
    inputs:
      calculation_ref: { from: task.calculate_t4_values.t4_calculation_ref, required: true }
    outputs:
      artifact_ids: { type: array }
    execution_modes: [full, preview]

completion:
  required_tasks:
    - prepare_t4_artifacts
  output_types:
    - t4_slip_set
```

The example is illustrative. Exact task decomposition must match the
existing T4 services and database model.

### 5.2 Registry requirements

Each capability must define:

-   Stable capability ID and version.
-   User-facing description and intent examples.
-   Capability kind: operation, workflow, or end-to-end.
-   Target/input schema.
-   Allowed scope and default scope.
-   Task definitions and dependency edges.
-   Executor ID for every task.
-   Input bindings and output schemas.
-   Supported execution modes.
-   Required and optional inputs.
-   Whether assumptions/placeholders are permitted.
-   Completion criteria.
-   Artifact types produced.
-   Replanning rules and invalidation dependencies.

### 5.3 Reusable sub-capabilities

A capability may call another capability's task or service as a
dependency, but dependency reuse must not create a separate top-level
execution unless explicitly requested.

For example, `tax.t4.generate` can reuse employee retrieval and
payroll-history retrieval. It must not invoke `payroll.run` simply
because payroll data is involved.

Represent reusable work as task templates or executor dependencies, not
as implicit workflow expansion.

### 5.4 Registry validation

At application startup or deployment time:

1.  Validate capability schema.
2.  Confirm all executor IDs exist.
3.  Confirm every dependency references a defined task.
4.  Detect dependency cycles.
5.  Validate input/output bindings.
6.  Confirm completion criteria reference defined tasks.
7.  Run registry contract tests.

Reject invalid capability versions before they can be used by the
planner.

------------------------------------------------------------------------

## 6. Intent and scope resolution

### 6.1 Resolver output

The resolver receives the user's request and a limited context summary.
It returns a schema-validated object.

``` ts
interface ResolvedIntent {
  intent: string;
  capabilityId: string;
  capabilityVersion: number;
  scope: "operation" | "workflow" | "end_to_end";
  target: Record<string, unknown>;
  requestedOutcome: string;
  explicitInclusions: string[];
  explicitExclusions: string[];
  confidence: number;
  clarificationRequired: boolean;
  clarificationQuestions: Array<{
    key: string;
    question: string;
    reason: string;
  }>;
}
```

### 6.2 Resolver rules

1.  Match the narrowest capability that satisfies the request.
2.  Preserve explicit user boundaries.
3.  Do not add adjacent workflows based on domain convention alone.
4.  Resolve references such as "current pay period" from platform data,
    not by guessing.
5.  Distinguish a missing target value from an ambiguous intent.
6.  Ask for clarification only when multiple materially different
    capabilities or targets remain plausible.
7.  If the capability is clear but some execution inputs are missing,
    create the execution and let the runtime collect those inputs
    progressively.

### 6.3 Resolver prompt contract

The resolver prompt should include:

-   Capability catalog summaries and IDs.
-   Scope definitions.
-   User request.
-   Relevant tenant context summary.
-   Current execution context, if this is a follow-up.
-   Explicit scope inheritance/expansion rules.

It should not receive the entire database or unrestricted tool
descriptions.

### 6.4 Scope expansion

If the user later says "also prepare the CRA remittance," treat this as
an explicit new request. Create a linked execution or add a separately
scoped capability to the parent execution, depending on product UX.

Record:

-   Original scope.
-   New requested scope.
-   User message that caused expansion.
-   Added capability IDs.
-   Graph version and timestamp.

Never silently broaden the original graph.

------------------------------------------------------------------------

## 7. Dynamic Graph Planner

### 7.1 Planner responsibility

The planner converts a resolved capability and current blackboard
snapshot into an executable graph. It may add, remove, or revise tasks
only within the capability's declared boundaries.

The planner does not implement business logic. It selects registered
tasks, binds inputs, and describes dependencies.

### 7.2 Planner input

``` ts
interface PlannerInput {
  execution: Execution;
  resolvedIntent: ResolvedIntent;
  capabilityDefinition: CapabilityDefinition;
  blackboardSnapshot: BlackboardEntry[];
  existingTasks: Task[];
  recentEvents: ExecutionEvent[];
  availableExecutors: string[];
}
```

### 7.3 Planner output

``` ts
interface PlannedGraph {
  executionId: string;
  graphVersion: number;
  tasks: Array<{
    capabilityTaskId: string;
    taskType: string;
    dependencies: string[];
    inputBindings: Record<string, InputBinding>;
    executionMode: "full" | "partial" | "preview";
    rationale: string;
  }>;
  requestedInputs: Array<{
    key: string;
    prompt: string;
    inputType: string;
    required: boolean;
    blockingTaskIds: string[];
  }>;
  reusedOutputs: Array<{
    taskId: string;
    outputRef: string;
    reason: string;
  }>;
}
```

### 7.4 Planning constraints

-   Every planned task must exist in the capability definition.
-   Every executor must be registered.
-   Every dependency must exist in the planned graph or be satisfied by
    a reusable current output.
-   No cycles.
-   Do not recreate successful tasks if their inputs and capability
    version are unchanged.
-   Reuse valid artifacts and task outputs.
-   A missing input should block only dependent tasks.
-   Plan partial/preview mode only when declared by the capability.
-   Preserve completed work across graph revisions.
-   A planner cannot mark a task successful; only its executor can do
    that.
-   A planner cannot directly call arbitrary APIs or write domain
    records.

### 7.5 Graph versioning

Each material plan change creates a new graph version. Existing task
records remain for audit and history.

A graph revision should:

1.  Compare the new plan with the current graph.
2.  Retain unchanged tasks.
3.  Add new tasks.
4.  Mark removed, not-yet-started tasks as skipped or superseded.
5.  Mark affected completed outputs stale only when their input
    dependencies changed.
6.  Preserve unrelated successful tasks and artifacts.

------------------------------------------------------------------------

## 8. Task Graph Runtime

### 8.1 Runtime responsibilities

The runtime is deterministic orchestration software. It:

-   Persists graph and task state.
-   Determines which tasks are runnable.
-   Claims tasks using leases.
-   Dispatches executors.
-   Handles retries and timeouts.
-   Records outputs and artifacts.
-   Detects dependency changes.
-   Publishes events.
-   Triggers replanning when required.
-   Computes execution-level status.

### 8.2 Scheduler algorithm

A basic scheduler loop:

``` ts
async function scheduleExecution(executionId: string) {
  const execution = await store.getExecution(executionId);
  if (isTerminal(execution.status)) return;

  const tasks = await store.getTasks(executionId);

  const runnable = tasks.filter(task =>
    task.status === "pending" ||
    task.status === "ready" ||
    task.status === "retry_scheduled"
  ).filter(task => dependenciesSucceeded(task, tasks))
   .filter(task => requiredInputsAvailable(task));

  for (const task of runnable) {
    await dispatchWithLease(task);
  }

  await updateExecutionStatus(executionId);
}
```

Production implementation must use database transactions or atomic
claims to prevent two workers from executing the same task concurrently.

### 8.3 Dependency semantics

A task is runnable when:

-   All required predecessor tasks have succeeded, or an accepted
    reusable output satisfies the dependency.
-   All required input bindings resolve to current blackboard values or
    task outputs.
-   The task is not already leased by another worker.
-   The execution is not cancelled.

A dependency that is waiting for user input does not block unrelated
branches of the graph.

### 8.4 Worker claiming and leases

Use a lease-based claim model:

-   Worker claims a task in a transaction.
-   Task becomes `running`.
-   `lease_owner` and `lease_expires_at` are set.
-   Worker periodically renews the lease for long-running tasks.
-   If the worker dies and the lease expires, a recovery process returns
    the task to `ready` or schedules a retry.
-   Idempotency keys prevent duplicate domain effects.

Example SQL pattern:

``` sql
WITH candidate AS (
  SELECT id
  FROM execution_tasks
  WHERE status IN ('ready', 'retry_scheduled')
    AND (lease_expires_at IS NULL OR lease_expires_at < NOW())
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE execution_tasks t
SET status = 'running',
    lease_owner = :worker_id,
    lease_expires_at = NOW() + INTERVAL '2 minutes',
    attempt = attempt + 1,
    started_at = COALESCE(started_at, NOW()),
    updated_at = NOW()
FROM candidate
WHERE t.id = candidate.id
RETURNING t.*;
```

### 8.5 Retry policy

Retry only errors classified as transient:

-   Network timeout.
-   Temporary service unavailability.
-   Database deadlock or transient connection failure.
-   Rate limit with a retry-after interval.

Do not automatically retry:

-   Invalid input.
-   Business-rule rejection.
-   Missing required information.
-   Unsupported capability version.
-   Permission or tenant-boundary failure.

Use bounded exponential backoff with jitter. Persist attempt count and
final error.

### 8.6 Idempotency

Every executor invocation must receive an idempotency key derived from:

``` text
tenant_id + execution_id + task_id + graph_version + logical_operation
```

Backend adapters must pass the key to downstream services where
supported. For legacy services without idempotency support, implement an
operation ledger or deduplication record around the side effect.

### 8.7 Execution status calculation

Execution status is derived from task states:

-   `completed`: all required completion tasks succeeded and no required
    task remains unresolved.
-   `completed_with_issues`: completion criteria are satisfied but
    non-required tasks failed or optional inputs remain.
-   `waiting_for_input`: no further task can progress in the current
    graph because required user input is missing.
-   `running`: at least one task is running or runnable, including while
    other tasks wait for input.
-   `failed`: a required task reached a non-recoverable failure and no
    valid alternative plan exists.
-   `cancelled`: user or system cancelled the execution.

Expose both the summary status and task-level statuses.

------------------------------------------------------------------------

## 9. Blackboard and progressive information collection

### 9.1 Data state model

Every value has a state:

  -----------------------------------------------------------------------------------
  State                   Meaning                 Example
  ----------------------- ----------------------- -----------------------------------
  `known`                 Retrieved from a        Employee legal name from employee
                          trusted system source   record

  `assumed`               Provisional value       Default pay frequency
                          selected by policy or   
                          planner                 

  `placeholder`           Explicit stand-in for   `PAYROLL_ACCOUNT_NUMBER_REQUIRED`
                          an unavailable value    

  `missing`               Known to be required    Payroll account number
                          but not supplied        

  `validated`             Value passed the        Confirmed pay period dates
                          relevant domain         
                          validation              
  -----------------------------------------------------------------------------------

Assumptions and placeholders must never be represented as ordinary known
facts.

### 9.2 Provenance

Every blackboard entry records where it came from:

-   Existing database record.
-   User message or form response.
-   Uploaded document.
-   Deterministic task output.
-   Explicit platform assumption.

For assumptions, also record the policy or rule used to select the
value. Do not infer user consent from an assumption.

### 9.3 Progressive input collection

When a task requires a missing value:

1.  The executor returns a typed `MissingInput` result.
2.  Runtime records the missing key and task dependency.
3.  Input Request service creates or updates a user-facing request.
4.  The task moves to `waiting_for_input`.
5.  Scheduler continues other runnable tasks.
6.  On user response or upload, Event Processor validates and writes the
    new blackboard entry.
7.  Runtime marks only affected tasks stale/ready and schedules them.
8.  Planner runs again if the event changes graph structure or
    capability inputs.

### 9.4 Assumption policy

Assumptions should be defined by capability policy, not improvised ad
hoc by the LLM.

Example:

``` yaml
assumptions:
  - key: company.pay_frequency
    policy: common_default_if_unknown
    allowed_values: [weekly, biweekly, semi_monthly, monthly]
    default: biweekly
    state: assumed
    replace_when:
      - user_provides_value
      - authoritative_company_record_found
```

The system should make assumptions visible and easy to correct. When
corrected, the runtime must identify dependent calculations and
artifacts and recompute them.

### 9.5 User response handling

A user response should be interpreted against open input requests first.
If it answers an existing request, update that key rather than creating
a new unrelated fact.

If a response is ambiguous, ask a focused clarification. Preserve the
original request and all unrelated task state.

------------------------------------------------------------------------

## 10. Event-driven execution

### 10.1 Event types

Use a durable event table initially. A separate message broker can be
introduced when throughput requires it.

``` ts
type ExecutionEventType =
  | "execution.created"
  | "intent.resolved"
  | "graph.planned"
  | "task.ready"
  | "task.started"
  | "task.succeeded"
  | "task.failed"
  | "task.waiting_for_input"
  | "blackboard.value_added"
  | "blackboard.value_changed"
  | "input_request.created"
  | "input_request.answered"
  | "file.uploaded"
  | "artifact.created"
  | "artifact.staled"
  | "scope.expanded"
  | "execution.completed";

interface ExecutionEvent {
  id: string;
  tenantId: string;
  executionId: string;
  type: ExecutionEventType;
  aggregateVersion: number;
  payload: Record<string, unknown>;
  occurredAt: string;
  processedAt?: string;
}
```

### 10.2 Event processing

Event processing must be idempotent. Use an inbox/outbox pattern:

-   Write state changes and outgoing events in the same database
    transaction.
-   A dispatcher publishes outbox events.
-   Consumers record processed event IDs.
-   Duplicate delivery is safe.
-   Failed event handling can be retried.

### 10.3 Replanning triggers

Replan when:

-   Intent or target is clarified.
-   A new required input arrives.
-   An uploaded file is parsed and changes available facts.
-   A task output reveals a previously unknown dependency.
-   A user explicitly expands scope.
-   An upstream fact changes and affects the task graph.

Do not replan after every minor status update. Use targeted triggers and
debounce bursts of related events.

------------------------------------------------------------------------

## 11. Domain task executors and backend adapters

### 11.1 Executor contract

Each task executor implements a narrow typed contract.

``` ts
interface TaskExecutor<I, O> {
  executorId: string;
  inputSchema: JSONSchema;
  outputSchema: JSONSchema;
  execute(
    input: I,
    context: {
      tenantId: string;
      executionId: string;
      taskId: string;
      idempotencyKey: string;
      mode: "full" | "partial" | "preview";
      cancellationSignal?: AbortSignal;
    }
  ): Promise<ExecutorResult<O>>;
}

type ExecutorResult<O> =
  | { status: "succeeded"; output: O; artifacts?: ArtifactDraft[] }
  | { status: "partial"; output: O; missingInputs: MissingInput[]; artifacts?: ArtifactDraft[] }
  | { status: "waiting_for_input"; missingInputs: MissingInput[] }
  | { status: "failed"; error: TaskError };
```

### 11.2 Executor design rules

-   One executor performs one bounded operation.
-   Inputs and outputs are schema-validated.
-   Tenant identity comes from trusted execution context, not
    LLM-generated arguments.
-   Executors call existing domain services through adapters.
-   Executors do not ask the user questions directly.
-   Executors do not make planning decisions.
-   Executors return structured missing-input information.
-   Executors are idempotent or protected by deduplication.
-   Executors emit artifacts through the artifact service, not arbitrary
    file paths.

### 11.3 Backend adapter layer

Create adapters around existing services instead of exposing the
database directly to the LLM or planner.

Example adapter surface:

``` ts
interface PayrollBackend {
  getCurrentPayPeriod(tenantId: string): Promise<PayPeriod>;
  listEmployees(tenantId: string, filter?: EmployeeFilter): Promise<Employee[]>;
  getAnnualPayrollHistory(
    tenantId: string,
    taxYear: number,
    employeeIds?: string[]
  ): Promise<PayrollHistoryRef>;
  calculatePayroll(input: PayrollCalculationInput): Promise<PayrollCalculationRef>;
  calculateT4(input: T4CalculationInput): Promise<T4CalculationRef>;
  prepareT4Artifacts(input: T4PreparationInput): Promise<ArtifactDraft[]>;
}
```

The exact API is determined by the current backend. Keep orchestration
contracts stable even if underlying services change.

------------------------------------------------------------------------

## 12. API design

Expose an execution-oriented API to the frontend. Do not make the chat
transcript the system of record.

### 12.1 Create execution

`POST /api/executions`

Request:

``` json
{
  "request": "Generate T4 slips for tax year 2026"
}
```

Response:

``` json
{
  "executionId": "ex_123",
  "status": "resolving_intent",
  "createdAt": "2026-12-09T04:00:00Z"
}
```

The request should return quickly. Planning and execution continue
asynchronously.

### 12.2 Get execution

`GET /api/executions/{executionId}`

Returns:

-   Execution summary.
-   Resolved intent and scope.
-   Current graph version.
-   Progress summary.
-   Task statuses.
-   Open input requests.
-   Current artifacts.
-   Recent execution events.

### 12.3 Submit input

`POST /api/executions/{executionId}/inputs`

``` json
{
  "inputRequestId": "ir_456",
  "key": "company.payroll_account_number",
  "value": "..."
}
```

Validate that the input request belongs to the execution and tenant. Do
not accept arbitrary key writes from the client without authorization
and schema validation.

### 12.4 Upload file

`POST /api/executions/{executionId}/files`

Use a pre-signed upload flow or the platform's existing file service.
After upload, emit `file.uploaded` with a storage reference and
metadata. File parsing is a separate task.

### 12.5 Expand scope

`POST /api/executions/{executionId}/scope`

``` json
{
  "request": "Also prepare the CRA remittance for this period"
}
```

The resolver processes the new request and creates a linked execution or
a separately scoped graph segment. Record the explicit scope expansion.

### 12.6 Cancel execution

`POST /api/executions/{executionId}/cancel`

Cancellation is cooperative. Stop new task dispatches, signal running
workers, and preserve completed artifacts and audit history.

### 12.7 Live updates

Use Server-Sent Events initially, or WebSockets if already standard in
the application.

`GET /api/executions/{executionId}/events`

Example event payload:

``` json
{
  "type": "task.succeeded",
  "executionId": "ex_123",
  "taskId": "task_4",
  "title": "Retrieved annual payroll history",
  "occurredAt": "2026-12-09T04:01:15Z"
}
```

The frontend should render task-level progress, input requests, and
artifacts as the execution evolves.

------------------------------------------------------------------------

## 13. Suggested PostgreSQL schema

A practical initial set of tables:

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
executor_registry (optional; static registry can be code/config)
```

Recommended constraints and indexes:

-   Every row tenant-scoped where applicable.
-   Foreign keys from tasks/artifacts/events to execution.
-   Unique `(execution_id, graph_version, capability_task_id)` where
    task identity permits.
-   Unique idempotency key per logical task operation.
-   Index `(execution_id, status)` on tasks.
-   Index `(tenant_id, created_at)` on executions.
-   Index `(execution_id, key, created_at)` on blackboard entries.
-   Index `(execution_id, status)` on input requests.
-   Index `(processed_at)` on outbox/inbox processing.
-   Use optimistic concurrency with `aggregate_version` or row version
    columns.

Use JSONB for flexible schemas and payloads, but keep lifecycle, tenant,
status, version, and relationship fields as typed columns.

------------------------------------------------------------------------

## 14. LLM integration

### 14.1 Use LLMs for

-   Intent classification.
-   Scope resolution.
-   Mapping user language to registered capabilities.
-   Creating a graph from a capability template.
-   Selecting among registered execution modes.
-   Extracting candidate facts from uploaded documents.
-   Interpreting user responses to open input requests.
-   Deciding whether a graph revision is required.
-   Producing concise progress explanations.

### 14.2 Do not use LLMs for

-   Payroll arithmetic.
-   Tax calculations.
-   Database query generation and direct execution.
-   Arbitrary API invocation.
-   Authoritative validation.
-   Task status transitions.
-   Deciding that a task succeeded.
-   Creating unregistered executor names.
-   Overriding tenant permissions.

### 14.3 Structured output

All LLM outputs must use JSON-schema-constrained structured output.
Validate again in application code.

Treat model output as untrusted input. Reject:

-   Unknown capability IDs.
-   Unknown task IDs.
-   Unknown executor IDs.
-   Invalid input bindings.
-   Cyclic dependencies.
-   Scope expansion not requested by the user.
-   Unsupported execution modes.

### 14.4 Context minimization

Send the model:

-   User request.
-   Relevant capability summaries.
-   Relevant current facts and their states.
-   Current graph summary.
-   Recent events needed for the decision.

Do not send entire employee records, payroll ledgers, or unrelated
tenant data. Use opaque references for sensitive domain objects and let
deterministic executors retrieve the required data.

### 14.5 Model failure behavior

If intent resolution or planning fails:

-   Preserve the execution record.
-   Store the model error and request correlation ID.
-   Retry transient provider failures within a bounded policy.
-   Do not dispatch an unvalidated graph.
-   Surface a recoverable execution status and actionable message.

------------------------------------------------------------------------

## 15. Artifact versioning and recomputation

### 15.1 Input snapshots

Every artifact stores the blackboard entry IDs or task output versions
used to produce it.

### 15.2 Change propagation

When a blackboard value changes:

1.  Find tasks whose input bindings reference the changed key or entry.
2.  Mark affected pending/running tasks for re-evaluation.
3.  Mark affected completed tasks `stale` if their output is no longer
    valid.
4.  Mark artifacts produced by those tasks `superseded` or stale.
5.  Re-run affected tasks in dependency order.
6.  Preserve unrelated tasks and artifacts.

### 15.3 Avoid unnecessary recomputation

Use content hashes or normalized input snapshots to determine whether a
meaningful input changed. A repeated upload with identical normalized
content should not trigger a full recomputation.

### 15.4 Artifact lineage

Expose lineage in the UI and API:

``` text
Artifact: T4 Slip Set v2
  generated by: prepare_t4_artifacts
  based on:
    - tax_year = 2026 [validated]
    - payroll_history = ref_abc [current]
    - employee_population = ref_xyz [current]
  supersedes: T4 Slip Set v1
```

------------------------------------------------------------------------

## 16. Frontend execution experience

The UI should be an execution workspace, not a chat-only interface.

### 16.1 Primary execution view

Display:

-   User's requested outcome and resolved scope.
-   Overall execution status.
-   Live task list grouped by progress state.
-   Tasks currently running.
-   Tasks waiting for specific information.
-   Assumptions and placeholders.
-   Generated artifacts and versions.
-   Recent events and changes.

### 16.2 Concurrent information requests

Show missing inputs as actionable requests while the execution
continues. Example:

``` text
Generating T4 slips for 2026

Completed
  ✓ Retrieved employee records
  ✓ Retrieved annual payroll history

Running
  • Calculating T4 values

Needs information
  • Confirm payroll account number

Generated
  • Annual payroll summary (draft)
```

The exact task list depends on the capability graph. Do not display
unrelated workflow tasks.

### 16.3 Assumption presentation

Display each assumption with:

-   The assumed value.
-   Why it was selected.
-   Which tasks or artifacts depend on it.
-   A direct correction action.

When changed, show which outputs are being recomputed.

### 16.4 Progress language

Use factual task-derived updates:

-   "Retrieved employee records."
-   "Parsed the uploaded employee list: 18 records found."
-   "Payroll calculation is waiting for approved hours for 2 employees."
-   "T4 draft set generated. 3 employee records need additional
    information."

Do not invent percentages. If displaying a percentage, calculate it from
defined graph weights or completed required tasks and label it as an
estimate.

------------------------------------------------------------------------

## 17. Security, tenancy, and audit

The orchestration layer handles sensitive payroll data and must inherit
the platform's existing security model.

Minimum requirements:

-   Enforce tenant isolation at API, runtime, adapter, and database
    layers.
-   Derive tenant and user identity from authenticated server context.
-   Apply role/permission checks before executor dispatch.
-   Keep secrets and credentials out of prompts, logs, and event
    payloads.
-   Encrypt sensitive data at rest and in transit according to platform
    standards.
-   Redact sensitive fields from telemetry.
-   Audit user requests, scope changes, inputs, assumptions, task
    attempts, artifact versions, and backend side effects.
-   Validate uploaded files and scan them using the existing
    file-security pipeline.
-   Treat uploaded content and model output as untrusted data.
-   Restrict executor access to the minimum required domain services.

The LLM must never be the authority for authorization or tenant
boundaries.

------------------------------------------------------------------------

## 18. Observability and operations

### 18.1 Correlation

Propagate these identifiers through every service call:

-   `tenant_id`
-   `execution_id`
-   `graph_version`
-   `task_id`
-   `attempt`
-   `event_id`
-   `trace_id`

### 18.2 Metrics

Track:

-   Executions created by capability.
-   Intent-resolution success and clarification rate.
-   Planning latency and graph size.
-   Task queue wait time.
-   Task duration and retry rate by executor.
-   Percentage of tasks completed without user input.
-   Number and age of open input requests.
-   Replanning frequency.
-   Artifact generation and staleness rates.
-   Failed executions by error category.
-   Backend adapter latency and failure rate.

### 18.3 Logs

Use structured logs. Never log SINs, bank details, payroll account
numbers, or full payroll payloads. Log opaque record IDs and redacted
summaries.

### 18.4 Operational dashboards

At minimum, provide:

-   Active executions by status.
-   Tasks by status and executor.
-   Expired worker leases.
-   Retry queue depth.
-   Oldest open input request.
-   Event outbox backlog.
-   LLM provider errors and latency.
-   Backend adapter errors.

------------------------------------------------------------------------

## 19. Failure and recovery behavior

  -----------------------------------------------------------------------
  Failure                             Required behavior
  ----------------------------------- -----------------------------------
  Worker process crashes              Lease expires; task is reclaimed

  Duplicate event delivery            Inbox deduplication makes it safe

  LLM provider unavailable            Keep execution durable; retry or
                                      surface recoverable failure

  Backend timeout                     Retry if transient and idempotent

  Invalid user input                  Keep input request open and return
                                      validation details

  Upload parsing failure              Preserve upload; mark parse task
                                      failed with reason

  Upstream fact changes               Mark dependent outputs stale and
                                      recompute

  Capability version changes          Pin existing execution to its
                                      capability version unless
                                      explicitly migrated

  User cancels                        Stop new dispatch; signal running
                                      tasks; preserve history

  Planner proposes invalid graph      Reject graph; preserve prior valid
                                      graph
  -----------------------------------------------------------------------

A restart must not lose executions, task state, input requests, or
artifacts. All critical orchestration state is persisted.

------------------------------------------------------------------------

## 20. Recommended implementation stack

Use the stack already established by the T4 application where practical.
The following is a reference implementation, not a requirement to
replace working infrastructure.

  Layer                  Initial recommendation
  ---------------------- ------------------------------------------------------
  API                    Existing backend framework
  Durable state          PostgreSQL
  Queue/event delivery   PostgreSQL outbox + worker polling initially
  Runtime                Application-owned task graph runtime
  LLM                    Structured-output model API for resolver and planner
  File storage           Existing object/file storage
  Live UI updates        Server-Sent Events
  Observability          Existing logging/tracing stack

### 20.1 LangGraph and Temporal

These are optional implementation choices, not architectural
dependencies.

-   **LangGraph** can implement stateful LLM decision flows, especially
    resolver/planner steps.
-   **Temporal** can provide durable workflow execution, timers,
    retries, and long-running waits.
-   A custom PostgreSQL-backed task runtime is also viable for the first
    version if the required semantics are implemented and tested.

Do not adopt both frameworks by default. First establish the execution
contracts and state model. Choose one orchestration substrate based on
operational requirements and team familiarity.

------------------------------------------------------------------------

## 21. Build plan

Implement vertically, beginning with one capability and the complete
execution loop.

### Phase 1 --- Runtime foundation

1.  Create `executions`, `execution_graph_versions`, `execution_tasks`,
    `blackboard_entries`, `input_requests`, `artifacts`, and
    `execution_events`.
2.  Implement execution creation and status APIs.
3.  Implement task dependency evaluation.
4.  Implement worker claiming, leases, retries, and idempotency.
5.  Implement event/outbox processing.
6.  Build a minimal execution UI showing task states.

**Exit criteria:** A static task graph can run asynchronously, persist
progress, recover after worker restart, and expose status to the UI.

### Phase 2 --- Capability registry and deterministic execution

1.  Define capability schema and loader.
2.  Implement registry validation.
3.  Register executor contracts.
4.  Implement backend adapters for existing payroll services.
5.  Implement artifact creation and input snapshots.
6.  Add contract tests for every executor.

**Exit criteria:** A capability definition can produce a graph that
executes real backend operations without an LLM.

### Phase 3 --- Intent and scope resolver

1.  Implement structured intent resolution.
2.  Add capability catalog retrieval.
3.  Add scope classification and target extraction.
4.  Validate resolver output against registry.
5.  Add explicit scope-boundary tests.

**Exit criteria:** Requests such as "Generate T4 slips" resolve only to
the T4 workflow and its dependencies.

### Phase 4 --- Dynamic graph planner

1.  Implement planner input/output schemas.
2.  Generate a graph from a registered capability and current
    blackboard.
3.  Validate graph structure and bindings.
4.  Add graph versioning and diffing.
5.  Preserve unchanged tasks and outputs.

**Exit criteria:** Planner can create and revise valid graphs without
duplicating completed work or expanding scope.

### Phase 5 --- Progressive inputs and events

1.  Implement missing-input results.
2.  Create input requests from blocked tasks.
3.  Accept user responses and uploads.
4.  Update blackboard with provenance.
5.  Resume affected tasks.
6.  Continue unrelated tasks while inputs are pending.
7.  Add assumption and placeholder policies.

**Exit criteria:** A task can wait for missing information while
independent tasks complete; a later answer resumes only affected work.

### Phase 6 --- First production capability

Choose one bounded capability, preferably one with useful read/prepare
artifacts and existing backend services. T4 generation is a suitable
candidate if the current annual payroll data and T4 calculation services
are available.

Implement the full path:

``` text
User request
  -> intent/scope resolution
  -> capability lookup
  -> graph planning
  -> task execution
  -> missing-input requests
  -> user response
  -> targeted recomputation
  -> artifact generation
  -> completion
```

Then add payroll run, employee import, CRA remittance, and ROE as
separate capability definitions. Do not combine them into one universal
workflow.

### Phase 7 --- Production hardening

1.  Load and concurrency testing.
2.  Tenant isolation and permission tests.
3.  Worker crash/recovery tests.
4.  Idempotency and duplicate-event tests.
5.  Model failure and malformed-output tests.
6.  Artifact lineage and invalidation tests.
7.  Operational dashboards and alerts.
8.  Capability version migration policy.

------------------------------------------------------------------------

## 22. Testing strategy

### 22.1 Intent and scope tests

Build a fixed evaluation set containing:

  -----------------------------------------------------------------------
  User request            Expected capability     Expected scope
  ----------------------- ----------------------- -----------------------
  "Generate T4 slips for  `tax.t4.generate`       workflow
  2026"                                           

  "Run payroll for the    `payroll.run`           workflow
  current pay period"                             

  "Add this employee"     `employee.create`       operation

  "Import this employee   `employee.import`       workflow
  spreadsheet"                                    

  "Prepare an ROE for     `employee.roe`          workflow
  employee 123"                                   

  "Also prepare the CRA   `cra.remittance`        explicit additional
  remittance"                                     workflow
  -----------------------------------------------------------------------

Assert that T4 generation does not create payroll-run or remittance
tasks.

### 22.2 Runtime tests

-   Independent tasks execute concurrently.
-   Dependent tasks wait for predecessors.
-   A waiting task does not block independent branches.
-   Duplicate events do not duplicate side effects.
-   Expired leases recover.
-   Retries stop at the configured limit.
-   Cancellation stops new dispatch.
-   Replanning preserves unchanged successful tasks.

### 22.3 Progressive-input tests

Scenario:

1.  Start an execution with some known company and employee data.
2.  Planner creates multiple branches.
3.  One branch requires a missing value and waits.
4.  Other branches complete.
5.  User supplies the missing value.
6.  Only dependent tasks resume.
7.  Affected artifacts are regenerated and versioned.
8.  Unrelated artifacts remain current.

### 22.4 Planner tests

Use schema validation plus invariant tests:

-   Unknown task rejected.
-   Unknown executor rejected.
-   Invalid binding rejected.
-   Dependency cycle rejected.
-   Out-of-scope task rejected.
-   Duplicate task rejected.
-   Completed task reused when inputs are unchanged.
-   Changed input causes only dependent work to be invalidated.

### 22.5 Executor tests

Every executor needs:

-   Input schema tests.
-   Output schema tests.
-   Tenant isolation tests.
-   Idempotency tests.
-   Transient failure tests.
-   Business validation tests.
-   Partial/preview mode tests where supported.

------------------------------------------------------------------------

## 23. Initial repository structure

Adapt this to the existing T4 codebase rather than forcing a repository
rewrite.

``` text
src/
  execution/
    api/
      execution.controller.ts
      execution.dto.ts
    domain/
      execution.model.ts
      task.model.ts
      graph.model.ts
      execution-status.ts
    runtime/
      scheduler.ts
      dependency-resolver.ts
      task-claimer.ts
      lease-reaper.ts
      retry-policy.ts
      graph-diff.ts
      status-aggregator.ts
    persistence/
      execution.repository.ts
      task.repository.ts
      blackboard.repository.ts
      artifact.repository.ts
      event.repository.ts
    events/
      event-bus.ts
      outbox-dispatcher.ts
      event-consumer.ts
    inputs/
      input-request.service.ts
      input-response.service.ts
    artifacts/
      artifact.service.ts
      artifact-lineage.service.ts
  intelligence/
    intent/
      intent-resolver.ts
      intent.schema.ts
      scope-policy.ts
    planner/
      graph-planner.ts
      planner.schema.ts
      graph-validator.ts
      graph-reconciler.ts
    llm/
      model-client.ts
      prompt-templates/
  capabilities/
    registry/
      capability-loader.ts
      capability-validator.ts
      capability.types.ts
    definitions/
      payroll.run.yaml
      employee.import.yaml
      tax.t4.generate.yaml
      cra.remittance.yaml
      employee.roe.yaml
  executors/
    executor-registry.ts
    employee/
    payroll/
    tax/
    cra/
    roe/
  adapters/
    payroll-backend.adapter.ts
    employee-backend.adapter.ts
    tax-backend.adapter.ts
  workers/
    task-worker.ts
    event-worker.ts
  observability/
    tracing.ts
    metrics.ts
    redaction.ts
```

------------------------------------------------------------------------

## 24. First implementation milestone: executable T4 workflow

The first concrete milestone should be a working `tax.t4.generate`
capability.

### 24.1 Required tasks

The exact tasks should align with existing services, but a baseline
graph is:

``` text
resolve_tax_year
       |
retrieve_employee_population
       |
retrieve_annual_payroll_history
       |
calculate_t4_values
       |
prepare_t4_artifacts
       |
publish_execution_result
```

Independent company-profile and employee-profile checks can run in
parallel with payroll-history retrieval if the capability requires them.
Do not add payroll processing or remittance tasks.

### 24.2 Expected progressive behavior

If employee records and payroll history exist:

-   Retrieve them immediately.
-   Calculate available T4 values.
-   Generate available draft artifacts.
-   Identify specific missing employee or company data.
-   Create input requests for those missing values.
-   Continue all unaffected employee calculations.
-   When new information arrives, recompute only affected T4 values and
    artifacts.

### 24.3 Acceptance criteria

The milestone is complete when:

1.  "Generate T4 slips for 2026" creates an execution with
    `tax.t4.generate` and `workflow` scope.
2.  The graph contains only T4 tasks and required data dependencies.
3.  Existing payroll history is retrieved through the current backend.
4.  Independent tasks run concurrently where possible.
5.  Missing values create input requests rather than stopping the whole
    execution.
6.  User input updates the blackboard with provenance.
7.  Affected tasks resume automatically.
8.  Artifacts are versioned and traceable to their inputs.
9.  The execution reaches a terminal status based on the T4 capability's
    completion criteria.
10. No payroll run, CRA remittance, or unrelated workflow is started.

------------------------------------------------------------------------

## 25. Engineering decisions to lock before implementation

These are the decisions that materially affect the first implementation:

1.  **Runtime substrate:** custom PostgreSQL-backed scheduler,
    LangGraph, Temporal, or a deliberate combination.
2.  **Backend integration boundary:** which existing services can be
    called through stable adapters.
3.  **Capability definition format:** YAML/JSON in source control for
    the initial release.
4.  **Task identity:** stable capability task IDs and deterministic task
    instance IDs.
5.  **Blackboard granularity:** versioned key/value entries with
    provenance.
6.  **Artifact storage:** existing document/object storage and
    structured artifact records.
7.  **Frontend update mechanism:** SSE or existing real-time
    infrastructure.
8.  **First capability:** T4 generation or another bounded workflow with
    existing backend coverage.

Recommended default: PostgreSQL-backed execution state,
source-controlled capability definitions, one LLM resolver, one LLM
planner, deterministic executors, and SSE progress updates. Keep the
first release small enough to validate the full execution loop before
introducing additional infrastructure.

------------------------------------------------------------------------

## 26. Reference implementation sequence

Build in this order:

1.  Execution and task persistence.
2.  Static DAG scheduler and worker leases.
3.  One deterministic executor calling an existing backend service.
4.  Blackboard entries and artifact lineage.
5.  Input request lifecycle and event-driven resume.
6.  Capability registry and validation.
7.  LLM intent/scope resolver.
8.  LLM graph planner and graph reconciliation.
9.  First complete capability.
10. Additional capabilities as independent registered workflows.

This sequence separates the hardest engineering concern---durable
execution---from the probabilistic LLM decisions. It also makes it
possible to test the runtime with deterministic plans before adding
model-generated plans.
