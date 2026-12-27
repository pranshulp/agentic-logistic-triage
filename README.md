# 🚚 Multi-Agent Logistics Triage

![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)
![Tests](https://img.shields.io/badge/tests-22%20passing-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

A small, runnable demo of **agentic AI in logistics operations**: incoming
operational events — delays, damage, customs holds, capacity problems — are
classified, routed to specialist agents, turned into action plans, and, when
the impact is high, **stopped at a human-approval gate** before anything
happens. Every step is written to an **audit trace**.

Implemented twice, with identical behaviour: **Python** (repo root) and
**Node.js** ([`node/`](node/)). Same agents, same dataset, same output, zero
dependencies, and **no API key needed** to run. This single README covers
both implementations equally.

Built by **Pranshul Pandey** — Senior Software Engineer, AI/ML & Cloud
(Google Cloud Professional ML Engineer, AWS Certified Developer,
NVIDIA GenAI Associate).

> **The point of this demo:** production agents don't fail because the model
> isn't smart enough. They fail without routing, guardrails, approval
> boundaries, and tracing. This repo is that harness — the part that decides
> whether an agent is safe to run in production.

---

## Table of contents

- [Overview](#overview)
- [Why agentic?](#why-agentic)
- [Features](#features)
- [Architecture](#architecture)
- [The agents](#the-agents)
- [Human-approval rules](#human-approval-rules)
- [Folder structure](#folder-structure)
- [Quick start](#quick-start)
- [CLI reference](#cli-reference)
- [Example input and output](#example-input-and-output)
- [Configuration: using a real LLM](#configuration-using-a-real-llm)
- [Testing](#testing)
- [Design decisions](#design-decisions)
- [Roadmap](#roadmap)
- [License](#license)

---

## Overview

Every day, logistics operations teams receive a stream of events: a truck is
stuck in traffic, a pallet arrives crushed, a shipment is held at customs, a
warehouse is full. Most of these are routine and follow a known playbook. A
few are expensive, critical, or unclear — and those need a human.

This project models that workflow as a **multi-agent system**:

1. An **Intake + Classifier** agent reads each event and labels it with a
   category (`delay`, `damage`, `customs`, `capacity`, or `unknown`), a
   severity (`low`, `medium`, `high`, `critical`), and a confidence score.
2. A **Router** sends the event to the matching **specialist agent** — or to
   a **human-review queue** when the classifier isn't confident.
3. The specialist produces a concrete **action plan** (summary + checklist).
4. A **human-approval gate** applies policy: routine plans auto-resolve;
   critical, expensive, strategic, or low-confidence plans stop and wait for
   a person, with the reason stated.
5. An **orchestrator** runs the whole graph and records an **audit trace**
   of every decision, so any outcome can be explained after the fact.

On the bundled synthetic dataset of 8 events, **5 auto-resolve and 3 stop
for a human** — a critical cold-chain pharma delay (€25,000 at risk), a
€15,000 water-damage case, and an unclassifiable invoice question.

## Why agentic?

A single prompt to a single model can summarise an event. It cannot, by
itself, be trusted to *act* on one. The agentic pattern splits the problem
into small, specialised steps with explicit control flow:

| Concern | Single LLM call | This harness |
|---|---|---|
| Routing | Model decides implicitly | Router is deterministic code |
| Safety | Hope the prompt holds | Approval gate enforces policy in code |
| Uncertainty | Model guesses anyway | Low confidence → human queue |
| Auditability | One opaque answer | Step-by-step trace per event |
| Model choice | Locked to one vendor | Mock rules, OpenAI, or Gemini — same graph |

The model is a replaceable component. **Reliability lives in the harness
around it** — routing, guardrails, approval boundaries, and tracing. That is
the engineering skill this demo is meant to show.

## Features

- 🤖 **7 agents**: intake/classifier, router, 4 specialists
  (delay, damage, customs, capacity), human-review queue, approval gate
- 🛑 **Policy-based human-approval gate** — critical severity, cost ≥
  €5,000, strategic customer at high severity, or confidence < 0.50
- 🧾 **Full audit trace** per event: signals matched, route taken, plan,
  gate decision and reason
- 🔌 **Pluggable classifier** — transparent rule-based mock by default;
  OpenAI or Gemini via one environment variable, with automatic fallback
- 🐍🟢 **Two implementations** — Python 3.10+ and Node.js 18+, behaviourally
  identical, both dependency-free
- 📦 **Synthetic dataset** — 8 realistic events, no real customer data
- ✅ **22 tests** — 11 Python (`unittest`) + 11 Node (`node:test`)
- 🖥️ **CLI** with `--trace`, `--approve-all`, `--json`, and `--data` flags
  in both implementations

## Architecture

### Agent graph

```mermaid
flowchart LR
    E["Logistics event<br/>delay / damage / customs / capacity"] --> I["Intake + Classifier<br/>category, severity, confidence"]
    I --> R{Router}
    R -->|delay| D[Delay specialist]
    R -->|damage| DM[Damage specialist]
    R -->|customs| C[Customs specialist]
    R -->|capacity| CA[Capacity specialist]
    R -->|unknown / low confidence| H[Human review queue]
    D --> G{Human-approval gate}
    DM --> G
    C --> G
    CA --> G
    H --> G
    G -->|within policy| A([Auto-resolved])
    G -->|high impact| P([Pending human approval])
    I -.-> T[(Audit trace)]
    R -.-> T
    G -.-> T
```

### One event, end to end

```mermaid
sequenceDiagram
    participant CLI
    participant Orchestrator
    participant Classifier as Intake + Classifier
    participant Router
    participant Specialist
    participant Gate as Human-approval gate
    participant Trace as Audit trace

    CLI->>Orchestrator: run(events)
    loop each event
        Orchestrator->>Classifier: classify(event)
        Classifier-->>Orchestrator: category, severity, confidence, signals
        Orchestrator->>Trace: classified
        Orchestrator->>Router: route(classification)
        Router-->>Orchestrator: specialist name
        Orchestrator->>Trace: routed
        Orchestrator->>Specialist: plan(event, classification)
        Specialist-->>Orchestrator: action plan (summary + steps)
        Orchestrator->>Trace: planned
        Orchestrator->>Gate: evaluate(event, classification, plan)
        alt within policy
            Gate-->>Orchestrator: auto_approved
            Orchestrator->>Trace: completed (auto_resolved)
        else high impact
            Gate-->>Orchestrator: approval_required + reasons
            Orchestrator->>Trace: completed (pending_human_approval)
        end
    end
    Orchestrator-->>CLI: results + traces
```

## The agents

| Agent | Responsibility | Input → Output |
|---|---|---|
| **Intake + Classifier** | Label the event | Event → category, severity, confidence, matched signals |
| **Router** | Pick the owner | Classification → specialist name (or human queue) |
| **Delay specialist** | Re-plan ETA, notify customer, log reason code | Event → action plan |
| **Damage specialist** | Quarantine goods, open claim, arrange replacement | Event → action plan |
| **Customs specialist** | Fix documents/tariff code, confirm duty, release | Event → action plan |
| **Capacity specialist** | Overflow storage, re-routing, planning alert | Event → action plan |
| **Human review queue** | Owns unknown / low-confidence events | Event → "a human decides" plan |
| **Human-approval gate** | Enforce approval policy | Event + classification + plan → auto-approved or approval-required with reasons |
| **Orchestrator** | Run the graph, record the trace | Events → results |

## Human-approval rules

Approval is **policy in code, not a prompt**. A plan stops for a human when
**any** of these hold (all matching reasons are reported):

| # | Rule | Threshold | Example from the dataset |
|---|---|---|---|
| 1 | Critical severity | `severity == critical` | EVT-005 cold-chain pharma delay |
| 2 | Estimated cost | `estimated_cost_eur >= €5,000` | EVT-007 wet cartons, €15,000 |
| 3 | Strategic customer, high severity | `customer_tier == strategic` and `severity == high` | — |
| 4 | Low classifier confidence | `confidence < 0.50` | EVT-006 invoice question (0.30) |

Everything else auto-resolves with the reason
`within auto-resolution policy (severity, cost, confidence)`.
Use `--approve-all` to simulate a human approving every gated plan.

## Folder structure

Both implementations share the dataset, docs, and this README. Module names
mirror each other one-to-one:

```text
agentic-logistic-triage/
├── README.md                  # This file — common to Python and Node.js
├── LICENSE                    # MIT
├── .gitignore
│
├── pyproject.toml             # Python packaging (console script: logistics-triage)
├── src/triage/                # ── Python implementation ──
│   ├── __init__.py
│   ├── __main__.py            # Enables: python3 -m triage
│   ├── models.py              # Event, Classification, ActionPlan, Approval, TraceEntry
│   ├── llm.py                 # Rule-based mock classifier + optional OpenAI/Gemini
│   ├── agents.py              # Classifier, Router, 4 specialists, approval gate
│   ├── orchestrator.py        # Runs the graph, records the audit trace
│   └── cli.py                 # Command-line demo
├── tests/
│   └── test_triage.py         # 11 Python tests: classifier, routing, gate, end-to-end
│
├── node/                      # ── Node.js implementation (same behaviour) ──
│   ├── package.json           # type: module, Node >= 18, no dependencies
│   ├── src/
│   │   ├── models.js          # Event, classification, plan, approval, trace types
│   │   ├── llm.js             # Rule-based mock classifier + optional OpenAI/Gemini
│   │   ├── agents.js          # Classifier, Router, 4 specialists, approval gate
│   │   ├── orchestrator.js    # Runs the graph, records the audit trace
│   │   └── cli.js             # Command-line demo (reads ../data/events.json)
│   └── test/
│       └── triage.test.js     # 11 Node tests (node:test)
│
├── data/
│   └── events.json            # 8 synthetic logistics events (shared by both)
└── docs/
    ├── example-output.txt     # Full captured run with traces
    ├── medium-article.md      # Article draft
    └── linkedin-post.md       # Post draft
```

## Quick start

Clone once, then run either implementation — both are dependency-free and
need no API key:

```bash
git clone https://github.com/pranshulp/agentic-logistic-triage.git
cd agentic-logistic-triage
```

### Python (3.10+)

```bash
# Run the demo on the synthetic dataset
PYTHONPATH=src python3 -m triage

# With the full audit trace per event
PYTHONPATH=src python3 -m triage --trace

# Simulate a human approving every gated plan
PYTHONPATH=src python3 -m triage --approve-all

# Machine-readable output
PYTHONPATH=src python3 -m triage --json
```

Or install it and use the console script:

```bash
pip install -e .
logistics-triage --trace
```

### Node.js (18+)

```bash
cd node

# Run the demo on the synthetic dataset (../data/events.json)
node src/cli.js

# With the full audit trace per event
node src/cli.js --trace

# Simulate a human approving every gated plan
node src/cli.js --approve-all

# Machine-readable output
node src/cli.js --json
```

## CLI reference

Both CLIs accept the same flags:

| Flag | Description |
|---|---|
| `--data <file>` | Events JSON file (default: `data/events.json`; Node: `../data/events.json`) |
| `--trace` | Print the full audit trace under each event |
| `--approve-all` | Simulate a human approving every gated plan |
| `--json` | Print results as JSON instead of text |
| `-h`, `--help` | Show usage (Node; Python via `argparse`) |

## Example input and output

Input — one event from [`data/events.json`](data/events.json):

```json
{
  "event_id": "EVT-005",
  "shipment_id": "SHP-1005",
  "title": "Cold chain pharma shipment delayed",
  "description": "Critical: refrigerated pharma load delayed after vehicle breakdown. Cold chain temperature window at risk, perishable goods.",
  "location": "A58, Tilburg, NL",
  "customer_tier": "strategic",
  "estimated_cost_eur": 25000
}
```

Output — identical from both implementations (full run in
[`docs/example-output.txt`](docs/example-output.txt)):

```text
[HUMAN] EVT-005  Cold chain pharma shipment delayed
  delay/critical (confidence 0.85) -> delay-specialist
  Plan: Re-plan delivery window and notify customer of new ETA (A58, Tilburg, NL).
    - Confirm current vehicle position and revised ETA
    - Check whether a later delivery slot avoids SLA penalty
    - Send proactive ETA update to customer
    - Log delay reason code for carrier scorecard
  Approval: critical severity; estimated cost EUR 25,000 >= EUR 5,000 threshold
  Status: pending_human_approval
    trace 1. [intake] received: EVT-005: Cold chain pharma shipment delayed
    trace 2. [intake-classifier] classified: delay/critical (confidence 0.85) - Matched delay signals: delay, breakdown
    trace 3. [router] routed: -> delay-specialist
    trace 4. [delay-specialist] planned: Re-plan delivery window and notify customer of new ETA (A58, Tilburg, NL).
    trace 5. [human-approval-gate] approval_required: critical severity; estimated cost EUR 25,000 >= EUR 5,000 threshold
    trace 6. [orchestrator] completed: status=pending_human_approval

Summary: 8 events | auto_resolved=5 | pending_human_approval=3
```

## Configuration: using a real LLM

The default classifier is a transparent rule-based mock, so the demo is
deterministic, free, and runs anywhere. Swap in a real model with one
environment variable — the agent graph around it does not change, in either
implementation:

| Variable | Values | Purpose |
|---|---|---|
| `TRIAGE_LLM` | `mock` (default), `openai`, `gemini` | Selects the classifier backend |
| `OPENAI_API_KEY` | your key | Required for `TRIAGE_LLM=openai` |
| `OPENAI_MODEL` | default `gpt-4o-mini` | OpenAI model override |
| `GEMINI_API_KEY` | your key | Required for `TRIAGE_LLM=gemini` |
| `GEMINI_MODEL` | default `gemini-2.0-flash` | Gemini model override |

```bash
# Python
TRIAGE_LLM=openai OPENAI_API_KEY=... PYTHONPATH=src python3 -m triage
TRIAGE_LLM=gemini GEMINI_API_KEY=... PYTHONPATH=src python3 -m triage

# Node.js
TRIAGE_LLM=openai OPENAI_API_KEY=... node node/src/cli.js
TRIAGE_LLM=gemini GEMINI_API_KEY=... node node/src/cli.js
```

If the LLM call fails, triage **falls back to the rule-based classifier**
and says so in the trace. Agents should degrade, not die.

## Testing

Both suites cover the classifier, routing, approval gate, and the
end-to-end run (8 events → 5 auto-resolved, 3 pending):

```bash
# Python — 11 tests (unittest; pytest also works)
PYTHONPATH=src python3 -m unittest discover -s tests -v
# or: python3 -m pytest

# Node.js — 11 tests (node:test)
cd node && npm test        # or: node --test
```

## Design decisions

1. **Approval is policy, not prompting.** Critical severity, cost ≥ €5,000,
   strategic customer at high severity, or classifier confidence < 0.50 →
   a human decides. Everything else auto-resolves. The gate is plain code,
   so it cannot be talked out of its rules.
2. **Low confidence is a routing signal.** Unknown events go to a human
   queue instead of being forced into a category. "I don't know" is a valid
   agent output.
3. **Every decision is traceable.** Category, matched signals, rationale,
   route, plan, gate reason — one audit log per event, suitable for
   post-incident review.
4. **The model is replaceable.** Mock rules today, OpenAI/Gemini tomorrow,
   same harness. Reliability lives in the harness, not the model call.
5. **Degrade, don't die.** LLM failures fall back to the rule-based
   classifier and are recorded in the trace.
6. **Zero dependencies, two runtimes.** Python and Node implementations
   mirror each other module-for-module and run on bare installs, so anyone
   can clone and run the demo in seconds.

## Roadmap

- [ ] Kafka / event-stream intake instead of a JSON file
- [ ] Evaluation harness: labelled events, regression gate on routing accuracy
- [ ] MCP tool server so specialists can call real TMS/WMS APIs safely
- [ ] Cost and loop budgets per agent run
- [ ] Web dashboard for the human-approval queue

## License

MIT — see [LICENSE](LICENSE).

---

*Part of a series of practical agentic-AI projects by Pranshul Pandey.
Companion project: a private Digital Twin platform with local RAG and MLOps.*
