# Autonomous Intent-Driven Progressive Execution Platform

## 1. Objective

Build an AI-first execution layer on top of an existing payroll
platform. Users express outcomes in natural language, such as:

-   Run payroll.
-   Generate T4 slips.
-   Prepare CRA remittances.
-   Add or import employees.
-   Prepare an ROE.
-   Handle payroll for my company.

The system identifies the requested intent and scope, constructs the
necessary task graph, and executes only that scope. It makes progress
immediately, even when information is incomplete, using available facts,
provisional assumptions, and explicit placeholders while requesting
missing information and continuing unrelated work.

The experience should not become a sequential onboarding questionnaire.
The agent drives execution.

## 2. Core architecture

**Autonomous Intent-Driven Progressive Execution Platform**

1.  **Intent and scope resolver:** Understands the requested outcome and
    determines whether it is a specific operation, a business workflow,
    or an end-to-end objective.
2.  **Capability registry:** Describes available business operations and
    workflows, including tasks, dependencies, and requirements.
3.  **Dynamic graph planner:** Constructs and revises the task graph
    required for the requested scope.
4.  **Task graph runtime:** Executes independent tasks concurrently,
    tracks dependencies, retries work, and resumes tasks after events.
5.  **Shared blackboard:** Maintains evolving business context: known
    facts, assumptions, placeholders, unresolved inputs, task status,
    and artifacts.
6.  **Event system:** Reacts to user information, uploads, task
    completion, and state changes.
7.  **Backend adapters:** Invoke existing payroll APIs and deterministic
    business operations.

The LLM determines what should happen. The runtime coordinates the work.
Existing backend services perform business operations.

## 3. Three levels of intent and scope

### Level 1: Specific operation

User: "Add a new employee."

Execute only employee creation: - Collect or extract employee
information. - Create the employee record. - Prepare the employee
profile. - Identify outstanding information. - Report progress.

**Scope: employee creation only.**

### Level 2: Business workflow

User: "Run payroll."

Execute the payroll workflow: - Resolve the requested pay period. -
Inspect employee records. - Gather payroll inputs. - Prepare
calculations. - Generate available payroll artifacts.

**Scope: payroll processing only.**

### Level 3: End-to-end business outcome

User: "Handle payroll for my company."

Interpret this as a broader objective that may span: - Company payroll
configuration. - Employee onboarding. - Pay schedule setup. - Payroll
processing. - CRA remittance workflows. - T4 preparation. - ROE-related
workflows when applicable.

**Scope: broader payroll lifecycle.**

The agent must not assume every request means the entire payroll
lifecycle. It executes only the requested scope.

## 4. Intent and scope resolver

This is the first component after receiving a user request. It
determines:

-   **Intent:** What does the user want to accomplish?
-   **Scope:** Specific operation, workflow, or end-to-end outcome?
-   **Target:** Which business entity, employee, period, or process?
-   **Capability:** Which registered capability best matches the
    request?
-   **Execution plan:** Which tasks are necessary?
-   **Dependencies:** Which existing records or other operations are
    needed?

  -----------------------------------------------------------------------
  User request            Classification          Execution scope
  ----------------------- ----------------------- -----------------------
  Add employee John       Operation               Employee creation

  Import employees        Workflow                Employee import

  Run payroll             Workflow                Payroll processing

  Generate T4 slips       Workflow                T4 preparation and
                                                  generation

  Prepare CRA remittance  Workflow                Remittance processing

  Create an ROE           Operation or workflow   ROE preparation

  Handle everything for   End-to-end              Broader payroll
  payroll                                         lifecycle
  -----------------------------------------------------------------------

A workflow can reuse other capabilities without automatically executing
every related capability. For example, generating T4 slips may require
retrieving payroll history, employee information, and annual totals. It
should not initiate a new payroll run or CRA remittance.

## 5. High-level architecture

``` text
                         USER REQUEST
                              |
                              v
                    INTENT & SCOPE RESOLVER
                  Intent / scope / target / capability
                              |
                              v
                      CAPABILITY REGISTRY
                 Available operations and workflows
                              |
                              v
                     DYNAMIC GRAPH PLANNER
                  Build or revise the required DAG
                              |
                              v
                      TASK GRAPH RUNTIME
                Schedule / execute / retry / resume
                              |
                   +----------+----------+
                   |                     |
                   v                     v
             SHARED BLACKBOARD       EVENT SYSTEM
             Facts and assumptions   Uploads / user input /
             Placeholders            task completion / changes
             Task outputs
             Artifacts
                   |                     |
                   +----------+----------+
                              |
                 +------------+------------+
                 |            |            |
                 v            v            v
              COMPANY      EMPLOYEE      PAYROLL
               TASKS        TASKS         TASKS
                 |            |            |
                 +------------+------------+
                              |
                              v
                      EXISTING BACKEND
              Database / APIs / calculations /
                 imports / report generation
                              |
                              v
                      GENERATED ARTIFACTS
```

## 6. Capability registry

The registry is a central catalog of what the payroll platform can do.
Each capability declares its identifier, domain, type (operation,
workflow, or end-to-end), tasks or reusable sub-capabilities,
dependencies, required inputs, backend tools, expected outputs, and
completion criteria.

Illustrative YAML:

``` yaml
domain: payroll

capabilities:

  payroll.run:
    type: workflow
    tasks:
      - resolve_pay_period
      - inspect_employees
      - collect_payroll_inputs
      - calculate_payroll
      - generate_payslips

  employee.create:
    type: operation
    tasks:
      - collect_employee_information
      - create_employee_record
      - configure_employee_profile

  employee.import:
    type: workflow
    tasks:
      - receive_employee_file
      - parse_employee_data
      - validate_employee_records
      - import_employees

  tax.t4:
    type: workflow
    tasks:
      - retrieve_annual_payroll_history
      - calculate_t4_values
      - prepare_t4_slips

  cra.remittance:
    type: workflow
    tasks:
      - retrieve_remittance_obligations
      - calculate_remittance_amount
      - prepare_remittance

  employee.roe:
    type: workflow
    tasks:
      - retrieve_employment_information
      - collect_separation_information
      - prepare_roe
```

This is illustrative, not a replacement for the actual business rules
and operations in the existing backend.

## 7. Dynamic task graph

The graph is not a fixed onboarding wizard. It is assembled and revised
for each objective.

``` text
User request
     |
     v
Resolve intent and scope
     |
     v
Identify capability
     |
     v
Inspect current business state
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
Continue until requested scope reaches its completion criteria
```

Tasks support partial execution. A task can produce the output currently
possible, identify unresolved inputs, save its result, and resume or
regenerate affected outputs when new information arrives.

## 8. Blackboard: shared, evolving business state

The blackboard is the shared working state for an execution. Task
workers read from and write to it through controlled interfaces.

Example:

``` json
{
  "objective": "payroll.run",
  "scope": "workflow",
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
    "t4": "outside_requested_scope"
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

Keep the value and its state together. Preserve provenance: existing
database record, user message, uploaded file, or agent assumption. Also
track artifact versions, timestamps, and relationships between facts and
tasks that consumed them.

## 9. Three kinds of graph nodes

Do not make every task an LLM agent. Use different node types.

### 9.1 LLM nodes

Use for language understanding and planning: - Interpret user intent. -
Resolve execution scope. - Extract multiple facts from user messages. -
Select capabilities. - Create or revise the task graph. - Identify
useful next actions. - Decide what information to request. - Summarize
progress.

### 9.2 Deterministic nodes

Use existing backend code and APIs: - Read and update database
records. - Create a payroll draft. - Import employees. - Validate
structured data. - Calculate payroll. - Generate reports and
documents. - Create or update schedules.

### 9.3 Wait and event nodes

Use for asynchronous dependencies: - Wait for an employee spreadsheet. -
Wait for a user correction. - React to an uploaded document. - Resume
when a prerequisite changes. - React to completion or failure of another
task.

A wait node should not hold up unrelated runnable tasks.

## 10. Scope inheritance and expansion

The agent must preserve the user's requested scope throughout execution.

Example:

User: "Generate T4 slips."

The agent executes only the T4 workflow. If it discovers missing
historical payroll records, it prepares available T4 work and identifies
the missing history. It does not automatically start an unrelated
payroll workflow.

If the user later says, "Also reconcile all outstanding payroll
periods," the planner expands the execution graph to include the
additional requested work.

The graph can be expanded dynamically without restarting the original
objective.

Track explicitly: - Tasks inside the requested scope. - Dependencies
required by the requested scope. - Related capabilities that are not
requested. - Newly requested scope expansions.

## 11. Task execution contracts

Illustrative TypeScript interfaces:

``` typescript
interface Execution {
  id: string;
  objective: string;
  scope: "operation" | "workflow" | "end_to_end";
  capability: string;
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

A more explicit task execution contract:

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

## 12. Technology choices

  -----------------------------------------------------------------------
  Component               Candidate technology    Responsibility
  ----------------------- ----------------------- -----------------------
  Intent resolver and     GPT / LLM with          Understand requests,
  planner                 structured tool calling resolve scope, plan
                                                  tasks

  Dynamic graph           LangGraph               Stateful agent and
  orchestration                                   graph orchestration

  Durable task execution  Temporal                Long-running execution,
                                                  retries, recovery,
                                                  waiting

  Shared blackboard       PostgreSQL              Facts, assumptions,
                                                  task state, provenance,
                                                  artifacts

  Event distribution      Redis Streams or a      Distribute task and
                          message broker          state-change events

  Task workers            Existing backend        Execute business
                          services                operations
  -----------------------------------------------------------------------

Start with one planner and multiple specialized task executors. Do not
begin with a collection of independent LLM agents.

Use LangGraph for planning and adaptive orchestration. Consider Temporal
when durable, independently managed business workflows, long waits,
retries, and recovery are required. They can be combined, but both are
not mandatory for the first prototype.

The existing database remains the source of truth for business records.
A vector database is not a prerequisite; payroll configuration is
primarily structured relational data.

## 13. Design principles

1.  **Outcome-oriented:** The user states the desired outcome, not the
    sequence of setup steps.
2.  **Scope-aware:** Execute only the operation, workflow, or end-to-end
    objective requested.
3.  **Progressive execution:** Do useful work as soon as possible.
4.  **Parallel by default where dependencies permit:** Independent tasks
    should not wait on one another.
5.  **Dynamic planning:** Build and revise the graph as new facts and
    events arrive.
6.  **Shared state:** Tasks operate against a common, versioned
    execution context.
7.  **Partial outputs:** Tasks can save useful intermediate artifacts
    and resume later.
8.  **Event-driven continuation:** New user information, uploads, and
    task completions trigger affected work.
9.  **Deterministic business operations:** Existing backend services
    remain responsible for calculations and database operations.
10. **Traceability:** Every task, state change, assumption, and artifact
    should be inspectable.

## 14. Recommended first prototype

Build the following before expanding to multiple business domains:

1.  An execution record representing the user's objective and scope.
2.  An intent and scope resolver.
3.  A capability registry for payroll operations and workflows.
4.  A PostgreSQL-backed blackboard.
5.  A task registry with dependencies and statuses.
6.  A scheduler that runs independent tasks concurrently.
7.  One LLM planner that can create and revise a task graph.
8.  Event handling for user messages, uploads, and task completion.
9.  A small set of payroll task workers that call existing backend APIs.
10. A progress view showing completed tasks, running tasks, assumptions,
    placeholders, and outstanding inputs.

Test with requests of different scopes: - "Add an employee." - "Import
employees." - "Run payroll." - "Generate T4 slips." - "Prepare CRA
remittance." - "Create an ROE." - "Handle everything for payroll."

Verify that each request selects the appropriate capability and executes
only the requested scope.

## 15. Architectural summary

**Autonomous Intent-Driven Progressive Execution Platform**

> The user specifies the desired outcome and scope. The AI identifies
> the appropriate capability, constructs the required execution graph,
> and completes that scope while progressively handling missing
> information.

The LLM figures out what should happen. The capability registry
describes what the platform can do. The task graph runtime coordinates
execution. The blackboard maintains evolving business context. Events
trigger continuation and replanning. Existing backend services perform
the actual business operations.

The central platform abstraction is the **Intent-Driven Task Graph
Runtime**, not the chatbot and not the LLM.
