# Research — Agentic / Conversational AI Architecture

Studied 3 December 2026. All findings are **concepts** — architecture
only. No code was copied from any reference; the codebase in this
repository is written from scratch.

Sources (public write-ups):

- Decagon's AI Agent Engine, as described in a product talk covered by
  ZenML: https://www.zenml.io/llmops-database/building-a-production-ai-agent-system-for-customer-support
- Decagon reviews and feature summaries: https://www.eesel.ai/blog/decagon-ai-review and
  https://companyview.io/software/decagon
- LangGraph production multi-agent patterns:
  https://smrussel.dev/blog/building-production-multi-agent-systems-with-langgraph/ and
  https://www.ephizen.com/blog/langgraph-agents-with-langfuse-part-2

## 1. Decagon — AI Agent Engine (conversational support)

Decagon builds AI agents for enterprise customer support (customers
include Chime, Duolingo, Figma, Notion, Dropbox). Its system is
described as an "AI Agent Engine" of five interconnected components
that form a data flywheel for continuous improvement.

**Core AI agent ("brain").** One brain per enterprise, loaded with
knowledge (articles, data), actions and workflows, and the ability to
perform specific actions (issue refunds, look up order status). It is
more than a simple ReAct loop: an ecosystem of agents works together,
reviews each other's work, and looks for specific qualities, abstracted
into a unified agent brain. The same brain serves chat, email, SMS, and
voice — the workflow logic stays the same, presentation and timing
adapt per channel.

**Agent Operating Procedures (AOPs).** Teams write workflows in plain
English instead of decision trees or code. Decagon compiles the
instructions into executable agent logic. Responsibility splits: CX
teams write the business logic (when to refund, when to escalate, how
to handle complaint types); engineers manage integrations and
guardrails. AOPs trigger real backend operations: refunds, account
changes, querying third-party systems. Trace View surfaces how a
specific AOP executed for one interaction.

**Tool calling and guardrails.** Sensitive actions (refunds, credits)
get guardrails defined case by case with the customer. Routing handles
escalation to human agents with a configurable handoff. Agent Assist
is a co-pilot for human agents: tickets arrive with history plus
AI-generated response suggestions and relevant knowledge.

**Quality loop.** Testing and QA simulate conversations at scale;
Experiments run live A/B tests of journeys; Watchtower does continuous
quality assurance; Insights and Reporting track containment and
resolution analytics. Answers are grounded in connected knowledge
through retrieval-augmented generation with source citations and
hybrid vector-and-keyword search. Sensitive-data redaction and
automatic call summarisation support compliance.

**Voice.** Decagon Voice (2025) handles inbound phone calls with the
same AOP logic as chat and email, adapting tone per channel. Later
additions: outbound voice and persistent user memory.

**Lessons taken for this project:**

- The agent is a **brain + procedures + tools + guardrails**, not a
  chatbot. Our Phase 1 demo engine mirrors that shape with a
  deterministic rule-based core.
- **Procedures in plain language** are a product feature, not
  configuration: our Playbooks page (Phase 2: editable, versioned).
- **Traceability is the product**: every answer must show its sources
  and its reasoning steps (our TraceView).
- **The quality loop is measurable**: containment, resolution, A/B
  experiments are Phase 4 analytics, and they become the case study's
  measured outcomes.

## 2. LangGraph — agent loop as a state machine

LangGraph models agents as **cyclic directed state machines
(StateGraph)**, not as free-form chat streams.

**The loop.** An agent is a loop: the model looks at the conversation
and decides either to call a tool or to answer. If it calls a tool,
the tool runs, the result is appended, and the model looks again.
That model → tools → model loop is the ReAct pattern, expressed as a
tiny graph: one reasoning node, one tool node, and a conditional edge
that loops back while there are tool calls to run.

**Typed state.** A robust agent starts with an explicit state schema
(messages, tool-call history, approval flags, retry counts). History
is append-only, which preserves provenance for telemetry and auditing.

**Supervisor–worker pattern.** In high-stakes systems, a hierarchical
supervisor routes to specialised worker agents, each with a scoped
domain, its own system prompt, and restricted tool privileges. This
prevents prompt bleed and reduces cost versus a free-form mesh of
agents talking to each other.

**Human-in-the-loop.** LangGraph's `interrupt()` pauses the graph
before an irreversible action so a human can approve, then resumes
from the exact spot. Checkpointers (in-memory or Postgres) persist
state so a run survives restarts. Guardrails include recursion limits
and input guardrails that reject out-of-scope requests before any
agent runs.

**Tracing.** Per-step tracing (e.g. Langfuse) turns a run into a step
tree, so debugging means reading a trace, not grepping JSON logs.

**Lessons taken for this project:**

- Our agent loop is a **typed state machine with a recorded trace**
  (Phase 1: deterministic engine; Phase 3: supervisor + workers).
- **Approval gates before mutating actions** (refunds above a
  threshold, cancellations) are a Phase 3 feature, modelled on
  `interrupt()`.
- **Checkpointed state** (Phase 3): conversations must survive a
  reload, with the full trace intact.
- **Per-step trace as the debugging surface**: our TraceView is the
  product's answer to "why did the agent do that?".

## 3. What this project deliberately does NOT copy

- No LangGraph / LangChain code, no Decagon code, no SDKs: the loop,
  the engine, the UI, and the procedures are written from scratch in
  TypeScript.
- No third-party model calls in Phase 1: the demo engine is
  deterministic and offline. A provider-agnostic model layer
  (local demo engine first, pluggable remote engine behind an
  environment key, never committed) is planned for Phase 3.
