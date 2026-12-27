# LinkedIn post draft — not yet published

Replace `<repo-url>` (and `<medium-url>` if used) after publishing.
Attach a screenshot of the CLI output or the architecture diagram.

---

I built a multi-agent system that triages logistics events — and knows
when to stop and ask a human. 🚚🤖

Incoming operational events (delays, damage, customs holds, capacity
problems) flow through specialist agents:

→ Intake/Classifier: category, severity, confidence
→ Router: one specialist queue per event
→ Delay / Damage / Customs / Capacity specialists: action plan + customer update
→ Human-approval gate: critical, expensive, or low-confidence plans stop for a person
→ Audit trace: every decision and its reason, logged

On my synthetic dataset: 5 of 8 events auto-resolved. The €25,000
cold-chain pharma delay, the €15,000 damage case, and one event the
classifier honestly couldn't categorise all stopped for human approval
— each with a stated reason.

The lesson I keep relearning: production agents don't fail because the
model isn't smart enough. They fail without routing, guardrails,
approval boundaries, and tracing. Reliability is engineered around the
model.

It runs with no API key (rule-based mock by default, OpenAI/Gemini
optional), pure Python, with tests.

Code: <repo-url>
Write-up: <medium-url>

What's the approval boundary in your agent systems — what is your agent
never allowed to do alone?

#AgenticAI #MLOps #AIEngineering #GenAI #Logistics #Python
