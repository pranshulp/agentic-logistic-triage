#!/usr/bin/env node
/** CLI demo: node src/cli.js [--data ../data/events.json] [--json] [--approve-all] [--trace] */
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LogisticsEvent } from "./models.js";
import { TriageOrchestrator } from "./orchestrator.js";

const STATUS_ICON = {
  auto_resolved: "AUTO ",
  pending_human_approval: "HUMAN",
  approved: "OK   ",
  rejected: "STOP ",
};

function printResult(result) {
  const { event, classification: cls } = result;
  console.log(`\n[${STATUS_ICON[result.status]}] ${event.event_id}  ${event.title}`);
  console.log(
    `  ${cls.category}/${cls.severity} ` +
      `(confidence ${cls.confidence.toFixed(2)}) -> ${result.routed_to}`,
  );
  console.log(`  Plan: ${result.plan.summary}`);
  for (const step of result.plan.steps) console.log(`    - ${step}`);
  console.log(`  Approval: ${result.approval.reason}`);
  console.log(`  Status: ${result.status}`);
}

function parseArgs(argv) {
  const args = { data: null, json: false, approveAll: false, trace: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") args.json = true;
    else if (arg === "--approve-all") args.approveAll = true;
    else if (arg === "--trace") args.trace = true;
    else if (arg === "--data") args.data = argv[++i];
    else if (arg === "-h" || arg === "--help") args.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function defaultDataPath() {
  // ../data/events.json relative to the node/ folder, wherever we are run from.
  const here = dirname(fileURLToPath(import.meta.url)); // node/src
  const candidates = [
    resolve(process.cwd(), "../data/events.json"),
    resolve(here, "../../data/events.json"),
  ];
  return candidates.find((path) => existsSync(path)) ?? candidates[1];
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(
      "Usage: node src/cli.js [--data ../data/events.json] [--json] [--approve-all] [--trace]",
    );
    return 0;
  }

  const raw = JSON.parse(readFileSync(args.data ?? defaultDataPath(), "utf8"));
  const events = raw.map((item) => LogisticsEvent.fromDict(item));
  const results = await new TriageOrchestrator().triageAll(
    events,
    args.approveAll ? true : null,
  );

  if (args.json) {
    console.log(JSON.stringify(results.map((r) => r.toDict()), null, 2));
    return 0;
  }

  console.log("=".repeat(72));
  console.log("MULTI-AGENT LOGISTICS TRIAGE");
  console.log("Intake -> Router -> Specialist -> Human-approval gate -> Audit trace");
  console.log("=".repeat(72));
  for (const result of results) {
    printResult(result);
    if (args.trace) {
      for (const entry of result.trace) {
        console.log(`    trace ${entry.step}. [${entry.agent}] ${entry.action}: ${entry.detail}`);
      }
    }
  }

  const counts = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  console.log("\n" + "-".repeat(72));
  console.log(
    `Summary: ${results.length} events | ` +
      Object.entries(counts)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([status, count]) => `${status}=${count}`)
        .join(" | "),
  );
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(err.message ?? err);
      process.exit(1);
    },
  );
}
