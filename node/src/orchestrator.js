/** Orchestrator: runs the agent graph and records an audit trace. */
import {
  SPECIALISTS,
  HumanApprovalGate,
  IntakeClassifierAgent,
  RouterAgent,
} from "./agents.js";
import { TriageResult } from "./models.js";

export class TriageOrchestrator {
  constructor() {
    this.classifier = new IntakeClassifierAgent();
    this.router = new RouterAgent();
    this.gate = new HumanApprovalGate();
  }

  /**
   * Run one event through the graph.
   *
   * humanDecision simulates the approver: true/false resolves a
   * pending approval, null leaves it pending (the safe default).
   */
  async triage(event, humanDecision = null) {
    const trace = [];
    const log = (agent, action, detail) =>
      trace.push({ step: trace.length + 1, agent, action, detail });

    log("intake", "received", `${event.event_id}: ${event.title}`);

    const classification = await this.classifier.run(event);
    log(
      this.classifier.name,
      "classified",
      `${classification.category}/${classification.severity} ` +
        `(confidence ${classification.confidence.toFixed(2)}) - ${classification.rationale}`,
    );

    const routedTo = this.router.run(classification);
    log(this.router.name, "routed", `-> ${routedTo}`);

    const plan = SPECIALISTS[routedTo].run(event, classification);
    log(routedTo, "planned", plan.summary);

    const approval = this.gate.run(event, classification, plan);
    let status;
    if (approval.required) {
      if (humanDecision === null) {
        status = "pending_human_approval";
        log(this.gate.name, "approval_required", approval.reason);
      } else {
        approval.approved = humanDecision;
        status = humanDecision ? "approved" : "rejected";
        log(
          this.gate.name,
          "human_decision",
          `${humanDecision ? "approved" : "rejected"} (${approval.reason})`,
        );
      }
    } else {
      status = "auto_resolved";
      log(this.gate.name, "auto_approved", approval.reason);
    }

    log("orchestrator", "completed", `status=${status}`);
    return new TriageResult({
      event,
      classification,
      routed_to: routedTo,
      plan,
      approval,
      status,
      trace,
    });
  }

  async triageAll(events, humanDecision = null) {
    const results = [];
    for (const event of events) {
      results.push(await this.triage(event, humanDecision));
    }
    return results;
  }
}
