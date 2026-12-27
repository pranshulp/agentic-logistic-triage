/** Tests: run with `npm test` or `node --test` (Node >= 18, no dependencies). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { HumanApprovalGate, RouterAgent } from "../src/agents.js";
import { classifyRuleBased } from "../src/llm.js";
import { Category, LogisticsEvent, Severity } from "../src/models.js";
import { TriageOrchestrator } from "../src/orchestrator.js";

const DATA = resolve(dirname(fileURLToPath(import.meta.url)), "../../data/events.json");

function event(overrides = {}) {
  return new LogisticsEvent({
    event_id: "T-1",
    title: "Truck delayed",
    description: "Delivery late, stuck in traffic",
    ...overrides,
  });
}

test("classifier: delay", () => {
  assert.equal(classifyRuleBased(event()).category, Category.DELAY);
});

test("classifier: damage, customs, capacity", () => {
  const cases = [
    ["Crushed pallet, goods broken", Category.DAMAGE],
    ["Customs inspection, tariff documents missing", Category.CUSTOMS],
    ["Warehouse full, no space, overbooked", Category.CAPACITY],
  ];
  for (const [text, expected] of cases) {
    assert.equal(classifyRuleBased(event({ title: text, description: text })).category, expected);
  }
});

test("classifier: unknown is low confidence", () => {
  const result = classifyRuleBased(event({ title: "Invoice question", description: "CSV or PDF?" }));
  assert.equal(result.category, Category.UNKNOWN);
  assert.ok(result.confidence < 0.5);
});

test("classifier: critical severity", () => {
  const result = classifyRuleBased(
    event({ title: "Cold chain delay", description: "Critical perishable pharma load delayed" }),
  );
  assert.equal(result.severity, Severity.CRITICAL);
});

test("router covers all categories", () => {
  const router = new RouterAgent();
  for (const category of Object.values(Category)) {
    const classification = classifyRuleBased(event());
    classification.category = category;
    assert.ok(router.run(classification));
  }
});

test("expensive plan needs approval", async () => {
  const result = await new TriageOrchestrator().triage(event({ estimated_cost_eur: 25_000 }));
  assert.equal(result.status, "pending_human_approval");
  assert.equal(result.approval.required, true);
});

test("cheap plan auto-resolves", async () => {
  const result = await new TriageOrchestrator().triage(event({ estimated_cost_eur: 100 }));
  assert.equal(result.status, "auto_resolved");
});

test("human can approve and reject", async () => {
  const expensive = event({ estimated_cost_eur: 25_000 });
  assert.equal((await new TriageOrchestrator().triage(expensive, true)).status, "approved");
  assert.equal((await new TriageOrchestrator().triage(expensive, false)).status, "rejected");
});

test("gate threshold boundary", async () => {
  const gate = new HumanApprovalGate();
  const result = await new TriageOrchestrator().triage(event({ estimated_cost_eur: 4_999 }));
  assert.equal(result.approval.required, false);
  assert.ok(gate);
});

test("dataset: all events triaged with trace", async () => {
  const events = JSON.parse(readFileSync(DATA, "utf8")).map((item) =>
    LogisticsEvent.fromDict(item),
  );
  const results = await new TriageOrchestrator().triageAll(events);
  assert.equal(results.length, events.length);
  for (const result of results) {
    assert.ok(result.trace.length >= 5);
    assert.equal(result.trace.at(-1).action, "completed");
    JSON.stringify(result.toDict()); // must be JSON-serialisable
  }
});

test("dataset: both auto and human paths, 5 auto / 3 pending", async () => {
  const events = JSON.parse(readFileSync(DATA, "utf8")).map((item) =>
    LogisticsEvent.fromDict(item),
  );
  const results = await new TriageOrchestrator().triageAll(events);
  const counts = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  assert.equal(results.length, 8);
  assert.equal(counts.auto_resolved, 5);
  assert.equal(counts.pending_human_approval, 3);
});
