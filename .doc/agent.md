RULE 1: I want to adopt a i learn you teach model. basically, you explain each step, and do coding step by step so i can digesting each module. Output one file each time, and explain context.
 RULE 2: Don't guess. Don't assume. Never IF. If you need say IF, ask me to confirm. When you need branches/options, ask me to pick one route for you.

 ## Handover for next session

 ### Product direction

 We are iterating horizontally, not by vertical use-case slices and not with a waterfall architecture plan.

 Contracts and abstractions are not planned or implemented in advance. We first make each horizontal layer work, then extract or add only what real behavior proves necessary.

 ### Stage 1: orchestration and dispatch

 Build the orchestration path:

 1. Receive a request or event.
 2. Use an agent to interpret and decide what should happen.
 3. Dispatch to every relevant destination: tools, agents, APIs, executors, or other systems.
 4. Support multiple destinations where relevant.
 5. Preserve a result or trace that makes dispatch decisions observable.

 Downstream destinations are placeholders in this stage. They may return a clearly marked placeholder result, while the dispatcher and orchestration behavior are real.

 Do not stop at route classification. The orchestration layer must actually dispatch.

 ### Later stages

 Replace placeholders one at a time with real implementations:

 - Web search
 - SQL analytics
 - RAG
 - General reasoning
 - Business execution and other destinations discovered as the project evolves

 Only implement what each stage requires. Do not expand into a complete runtime or contract system before behavior exists.