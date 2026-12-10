# Autonomous Progressive Execution Architecture (APEA)

## 1. Objective

Build an AI-first execution system on top of an existing payroll
platform.

A user should be able to express an outcome in natural language:

> Start a payroll run for the current pay period.

The system should immediately begin doing useful work. It should inspect
existing business data, construct a task graph, execute independent
tasks concurrently, use assumptions or placeholders where information is
missing, and continuously update its outputs as new information arrives.

The experience should not become a sequential onboarding questionnaire.
The agent drives execution and requests information while other work
continues.

The existing payroll backend, database, and business processes remain in
place.

## 2. Core architectural idea

**Goal-driven, asynchronous, graph-based agent execution with a shared
blackboard.**

Three components form the core:

1.  **Planner (LLM):** Interprets the user's objective, creates a task
    graph, decides what work is needed, and replans as new information
    becomes available.
2.  **Execution runtime:** Schedules and executes tasks, manages
    dependencies, supports parallelism, retries work, and resumes tasks
    after events.
3.  **Shared blackboard:** Holds the evolving business context: known
    facts, assumptions, placeholders, unresolved inputs, task status,
    and generated artifacts.

The LLM determines what should happen. The runtime coordinates the work.
Existing backend services perform deterministic business operations.

## 3. High-level architecture

``` text
                    USER INTENT
                         |
                         v
                  LLM PLANNER
          Understand goal / create or revise plan
                         |
                         v
                 TASK GRAPH RUNTIME
           Schedule / execute / retry / resume
                         |
              +----------+----------+
              |                     |
              v                     v
       SHARED BLACKBOARD        EVENT BUS
       Facts and assumptions    Uploads / user input /
       Placeholders             task completion / changes
       Task outputs
       Artifacts
              |                     |
              +----------+----------+
                         |
             +-----------+-----------+
             |           |           |
             v           v           v
         COMPANY      EMPLOYEE     PAYROLL
          TASKS        TASKS        TASKS
             |           |           |
             +-----------+-----------+
                         |
                         v
                EXISTING BACKEND
          Database / APIs / calculations /
             imports / report generation
                         |
                         v
                GENERATED ARTIFACTS
```

## 4. Example: "Start a payroll run"

The agent receives the user's intent and immediately creates an
execution.

It inspects the current database and creates a dynamic task graph. Tasks
that do not depend on missing information can start immediately.

  -----------------------------------------------------------------------
  Workstream                          Initial action
  ----------------------------------- -----------------------------------
  Payroll run                         Create a draft payroll run and
                                      resolve the requested pay period as
                                      far as possible

  Company configuration               Retrieve existing company
                                      information and identify missing
                                      payroll account details

  Pay schedule                        Inspect existing schedules; if
                                      absent, propose a provisional
                                      default such as biweekly

  Employees                           Inspect employee records; if none
                                      exist, create an employee-import
                                      task and request a spreadsheet

  Payroll preparation                 Prepare the run structure and
                                      determine which calculations or
                                      previews can be produced from
                                      available inputs

  Reporting                           Determine which payslip and T4
                                      outputs can be prepared from
                                      available payroll data
  -----------------------------------------------------------------------

The agent can communicate progress while tasks continue:

> Running. I've created the payroll draft and checked your company
> configuration. I don't have your CRA payroll account number yet;
> please provide it when available. I also don't see any employees, so
> I've prepared an employee import template. I've provisionally selected
> a biweekly schedule based on a common default. You can correct that at
> any time.

The agent does not wait for the user to answer before continuing
unrelated work.

When the employee spreadsheet arrives, the import task runs. Its outputs
update shared state and make dependent payroll tasks eligible to
continue.

## 5. Dynamic task graph

The graph is not a fixed onboarding wizard. It is assembled and revised
for each objective.

A simplified execution loop:

``` text
User objective
     |
     v
Inspect current state
     |
     v
LLM creates task graph
     |
     v
Scheduler finds runnable tasks
     |
     v
Execute independent tasks concurrently
     |
     v
Write results to blackboard
     |
     v
Publish task and state-change events
     |
     v
Re-evaluate dependencies and replan
     |
     +------> More runnable tasks? ------> Execute
     |
     +------> Missing user input? -------> Request input,
     |                                     keep other tasks running
     |
     v
Continue until the objective reaches its completion criteria
```

Tasks should support partial execution. A task can produce the output
currently possible, identify unresolved inputs, save its result, and
resume or regenerate affected outputs when new information arrives.

## 6. Blackboard: shared, evolving business state

The blackboard is the shared working state for an execution. All task
workers read from and write to it through controlled interfaces.

Example:

``` json
{
  "objective": "payroll.run",
  "execution_status": "executing",
  "context": {
    "company": {
      "payroll_account": {
        "value": null,
        "status": "missing"
      },
      "pay_frequency": {
        "value": "biweekly",
        "status": "assumed",
        "confirmed": false
      }
    },
    "employees": {
      "count": null,
      "status": "missing"
    },
    "pay_period": {
      "status": "provisional"
    }
  },
  "artifacts": {
    "payroll_run": "draft",
    "employee_import_template": "created",
    "payslips": "pending_employee_data",
    "t4": "pending_payroll_history"
  }
}
```

Suggested information states:

  State           Meaning
  --------------- ------------------------------------------------
  `known`         Retrieved from existing authoritative data
  `assumed`       Inferred or provisionally defaulted
  `missing`       Information is not available
  `placeholder`   An explicit unresolved value has been created
  `validated`     Information has passed the relevant validation
  `blocked`       A particular task cannot proceed yet

Keep the value and its state together. Preserve provenance, such as
whether a value came from an existing database record, a user message,
an uploaded file, or an agent assumption.

The blackboard should also track task outputs, artifact versions,
timestamps, and the relationships between facts and the tasks that
consumed them.

## 7. Three kinds of graph nodes

Do not make every task an LLM agent. Use different node types for
different responsibilities.

### 7.1 LLM nodes

Use for work that benefits from language understanding or planning:

-   Interpret the user's intent.
-   Extract multiple facts from a user message.
-   Create or revise the task graph.
-   Identify useful next actions.
-   Decide what information to request.
-   Summarize progress.

### 7.2 Deterministic nodes

Use existing backend code and APIs for predictable operations:

-   Read and update database records.
-   Create a payroll draft.
-   Import employees.
-   Validate structured data.
-   Calculate payroll.
-   Generate reports and documents.
-   Create or update schedules.

### 7.3 Wait and event nodes

Use for asynchronous dependencies:

-   Wait for an employee spreadsheet.
-   Wait for a user correction.
-   React to an uploaded document.
-   Resume when a prerequisite changes.
-   React to completion or failure of another task.

A wait node should not hold up unrelated runnable tasks.

## 8. Task contract

A task should expose its dependencies, inputs, outputs, status, and
unresolved information.

Illustrative TypeScript interfaces:

``` typescript
interface Execution {
  id: string;
  objective: string;
  status: string;
  graphVersion: number;
}

interface Task {
  id: string;
  executionId: string;
  type: string;
  dependencies: string[];
  status: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  unresolvedInputs: string[];
}

interface Blackboard {
  executionId: string;
  facts: Record<string, unknown>;
  assumptions: Record<string, unknown>;
  placeholders: Record<string, unknown>;
  artifacts: Record<string, unknown>;
}
```

A more explicit task execution contract can include:

``` typescript
interface AgentTask {
  id: string;
  objective: string;

  inputs: Record<string, {
    value: unknown;
    status: "known" | "assumed" | "missing" | "placeholder";
  }>;

  executionMode: "full" | "partial" | "preview";

  outputs: Artifact[];
  unresolvedInputs: string[];
  completionStatus: string;
}
```

These are conceptual contracts; adapt them to the existing backend and
persistence model.

## 9. Technology choices

  -----------------------------------------------------------------------
  Component               Candidate technology    Responsibility
  ----------------------- ----------------------- -----------------------
  Agent planner           GPT / LLM with          Interpret goals and
                          structured tool calling plan tasks

  Dynamic graph           LangGraph               Stateful agent and
  orchestration                                   graph orchestration

  Durable task execution  Temporal                Long-running execution,
                                                  retries, recovery, and
                                                  waiting

  Shared blackboard       PostgreSQL              Facts, assumptions,
                                                  task state, provenance,
                                                  and artifacts

  Event distribution      Redis Streams or a      Distribute task and
                          message broker          state-change events

  Task workers            Existing backend        Execute business
                          services                operations
  -----------------------------------------------------------------------

### Suggested implementation path

Start with one planner and multiple specialized task executors. Do not
begin with a collection of independent LLM agents.

Use LangGraph for planning and adaptive orchestration. Consider Temporal
when durable, independently managed business workflows, long waits,
retries, and recovery are required. The two can be combined, but both
are not mandatory for the first prototype.

The existing database remains the source of truth for business records.
A vector database is not a prerequisite for this architecture; payroll
configuration is primarily structured relational data.

## 10. Design principles

1.  **Outcome-oriented:** The user states the desired outcome, not the
    sequence of setup steps.
2.  **Progressive execution:** Do useful work as soon as possible.
3.  **Parallel by default where dependencies permit:** Independent tasks
    should not wait on one another.
4.  **Dynamic planning:** Rebuild or revise the graph as new facts and
    events arrive.
5.  **Shared state:** Tasks operate against a common, versioned
    execution context.
6.  **Partial outputs:** Tasks can save useful intermediate artifacts
    and resume later.
7.  **Event-driven continuation:** New user information, uploads, and
    task completions trigger affected work.
8.  **Deterministic business operations:** Existing backend services
    remain responsible for business calculations and database
    operations.
9.  **Traceability:** Every task, state change, assumption, and artifact
    should be inspectable.

## 11. Recommended first prototype

Build the following before expanding to multiple business domains:

1.  An execution record representing the user's objective.
2.  A PostgreSQL-backed blackboard.
3.  A task registry with dependencies and statuses.
4.  A scheduler that runs independent tasks concurrently.
5.  One LLM planner that can create and revise a task graph.
6.  Event handling for user messages, uploads, and task completion.
7.  A small set of payroll task workers that call existing backend APIs.
8.  A progress view that shows completed tasks, running tasks,
    assumptions, placeholders, and outstanding inputs.

Use the first payroll scenario as the prototype:

-   Create a payroll run draft.
-   Inspect company configuration.
-   Establish a provisional pay schedule when needed.
-   Create an employee import task and template.
-   Prepare payroll outputs as available information permits.
-   Replan and resume downstream tasks when new information arrives.

## 12. Architectural summary

**Autonomous Progressive Execution Architecture (APEA)**

> An agent should maximize completed work, not maximize completed
> questions.

The LLM figures out what should happen. The task graph runtime makes it
happen, tracks progress, coordinates partial execution, and responds to
new information. The blackboard maintains the evolving business context.
Existing backend services perform the actual business operations.

The central platform abstraction is the **Task Graph Runtime**, not the
chatbot and not the LLM.
