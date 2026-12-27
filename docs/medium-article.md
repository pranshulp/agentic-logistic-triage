# I Built a Multi-Agent System That Triages Logistics Events — With a Human-Approval Gate

*Draft for Medium — not yet published. Replace `<repo-url>` after pushing to GitHub.*

---

Most AI agent demos end at "the model answered." Production systems
can't. In logistics, an agent that confidently re-routes a €25,000
cold-chain pharma shipment without asking anyone is not impressive —
it's a liability.

So I built a small multi-agent system that triages logistics
operational events the way I'd want it done in production: specialist
agents, explicit routing, a human-approval gate for high-impact
actions, and an audit trace for every decision. It runs with no API
key, in pure Python, and the full code is here: <repo-url>

## The problem

Operational teams drown in events: a truck delayed on the A2, a crushed
pallet at unloading, a customs hold at the border, a warehouse that's
full. Each needs a different specialist, a different playbook, and a
different level of caution. The interesting question isn't "can an LLM
classify this?" — it's "what is the system allowed to do on its own?"

## The architecture

Five agent roles, one graph:

1. **Intake/Classifier** — reads the raw event, outputs category
   (delay, damage, customs, capacity), severity, confidence, and the
   exact signals that fired.
2. **Router** — sends the event to exactly one specialist queue.
   Unclassifiable events go to a human review queue instead of being
   forced into a category.
3. **Specialists** — delay, damage, customs, and capacity agents each
   produce a concrete action plan and a customer update message.
4. **Human-approval gate** — the guardrail. Critical severity, cost
   ≥ €5,000, a strategic customer at high severity, or classifier
   confidence below 0.50 stops the plan for a human. Everything else
   auto-resolves.
5. **Audit trace** — every step, decision, and reason, logged per event.

[Insert architecture diagram from the README]

## What happened on the synthetic dataset

8 events in, 5 auto-resolved, 3 stopped for a human — each with a
stated reason:

- The **critical cold-chain delay** (€25,000, pharma, temperature
  window at risk) → pending approval. Correct: no agent should
  silently re-plan that.
- The **€15,000 water-damage case** → pending approval on cost alone.
- The **invoice-format question** → the classifier said "unknown,
  confidence 0.30" and routed it to a human instead of hallucinating
  a category. Low confidence is a routing signal, not a failure.

## The model is the replaceable part

By default the classifier is a transparent rule-based mock — the demo
is deterministic and free to run. One environment variable swaps in
OpenAI or Gemini, and if that call fails, triage falls back to the
rules and says so in the trace.

That's the real lesson from building this: **reliability is engineered
around the model** — routing, approval boundaries, fallbacks, tracing.
The teams that win with agentic AI won't just have the best models.
They'll have the best harness.

## What's next

Kafka intake instead of a JSON file, an evaluation harness with a
regression gate on routing accuracy, and an MCP tool server so
specialists can call real transport/warehouse APIs inside the same
guardrails.

Code, tests, and example output: <repo-url>

*I'm a Senior Software Engineer working on AI/ML and cloud platforms
(Google Cloud Professional ML Engineer, AWS, NVIDIA GenAI). If you're
building agentic systems for operations, I'd love to compare notes.*
