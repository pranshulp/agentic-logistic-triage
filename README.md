# Multi-Agent Logistics Triage

A small, runnable demo of **agentic AI in logistics operations**: incoming
operational events (delays, damage, customs holds, capacity problems) are
classified, routed to specialist agents, turned into action plans, and —
when the impact is high — stopped at a **human-approval gate** before
anything happens. Every step is written to an **audit trace**.

Built by **Pranshul Pandey** (Senior Software Engineer, AI/ML & Cloud —
Google Cloud Professional ML Engineer, AWS Certified Developer, NVIDIA
GenAI Associate).

> **The point of this demo:** production agents don't fail because the
> model isn't smart enough. They fail without routing, guardrails,
> approval boundaries, and tracing. This repo is that harness, in ~600
> lines of dependency-free Python.

## Architecture

```mermaid
flowchart LR
    E[Logistics event<br/>delay / damage / customs / capacity] --> I[Intake + Classifier<br/>category, severity, confidence]
    I --> R[Router]
    R --> D[Delay specialist]
    R --> DM[Damage specialist]
    R --> C[Customs specialist]
    R --> CA[Capacity specialist]
    R --> H[Human review queue<br/>unknown / low confidence]
    D --> G{Human-approval gate<br/>critical? cost ≥ €5,000?<br/>strategic customer? low confidence?}
    DM --> G
    C --> G
    CA --> G
    H --> G
    G -->|within policy| A[Auto-resolved]
    G -->|high impact| P[Pending human approval]
    I -.-> T[(Audit trace)]
    R -.-> T
    G -.-> T
```

## Quick start (no API key needed)

Requires Python 3.10+. No dependencies.

```bash
git clone <this-repo>
cd agentic-logistics-triage

# Run the demo on the synthetic dataset
PYTHONPATH=src python3 -m triage

# With the full audit trace per event
PYTHONPATH=src python3 -m triage --trace

# Simulate a human approving every gated plan
PYTHONPATH=src python3 -m triage --approve-all

# Machine-readable output
PYTHONPATH=src python3 -m triage --json
```

Or install it: `pip install -e .` then run `logistics-triage`.

## Example output

Full run: [`docs/example-output.txt`](docs/example-output.txt)

```text
[HUMAN] EVT-005  Cold chain pharma shipment delayed
  delay/critical (confidence 0.85) -> delay-specialist
  Plan: Re-plan delivery window and notify customer of new ETA (A58, Tilburg, NL).
  Approval: critical severity; estimated cost EUR 25,000 >= EUR 5,000 threshold
  Status: pending_human_approval

Summary: 8 events | auto_resolved=5 | pending_human_approval=3
```

5 of 8 synthetic events auto-resolve; the critical cold-chain delay, the
€15,000 damage case, and the unclassifiable invoice question stop for a
human — each with a stated reason.

## Using a real LLM (optional)

The default classifier is a transparent rule-based mock, so the demo is
deterministic and free to run. Swap in a real model with one env var —
the agent graph around it does not change:

```bash
TRIAGE_LLM=openai OPENAI_API_KEY=... PYTHONPATH=src python3 -m triage
TRIAGE_LLM=gemini GEMINI_API_KEY=... PYTHONPATH=src python3 -m triage
```

If the LLM call fails, triage falls back to the rule-based classifier and
says so in the trace. Agents should degrade, not die.

## Project layout

```text
src/triage/
  models.py        Event, classification, plan, approval, trace types
  llm.py           Rule-based mock classifier + optional OpenAI/Gemini
  agents.py        Intake/Classifier, Router, 4 specialists, approval gate
  orchestrator.py  Runs the graph, records the audit trace
  cli.py           Command-line demo
data/events.json   8 synthetic logistics events (no real customer data)
tests/             11 tests (classifier, routing, gate, end-to-end)
docs/              Example output, article + post drafts
```

## Tests

```bash
PYTHONPATH=src python3 -m unittest discover -s tests -v
# or: python3 -m pytest
```

## Design decisions worth stealing

1. **Approval is policy, not prompting.** Critical severity, cost ≥
   €5,000, strategic customer at high severity, or classifier confidence
   < 0.50 → a human decides. Everything else auto-resolves.
2. **Low confidence is a routing signal.** Unknown events go to a human
   queue instead of being forced into a category.
3. **Every decision is traceable.** Category, signals, rationale, route,
   plan, gate reason — one audit log per event.
4. **The model is replaceable.** Mock rules today, OpenAI/Gemini tomorrow,
   same harness. Reliability lives in the harness.

## Roadmap

- [ ] Kafka/event-stream intake instead of a JSON file
- [ ] Evaluation harness: labelled events, regression gate on routing accuracy
- [ ] MCP tool server so specialists can call real TMS/WMS APIs safely
- [ ] Cost/loop budgets per agent run

## License

MIT — see [LICENSE](LICENSE).
