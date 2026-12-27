/**
 * The agents: Intake/Classifier, Router, Specialists, Approval gate.
 *
 * Each agent is a small, testable unit with one job. The orchestrator
 * wires them together and records every step in an audit trace.
 */
import * as llm from "./llm.js";
import { Category, Severity } from "./models.js";

// Actions above this cost (EUR) or at critical severity need a human.
export const APPROVAL_COST_THRESHOLD_EUR = 5_000;

export class IntakeClassifierAgent {
  /** Reads a raw event and classifies category + severity. */
  name = "intake-classifier";

  async run(event) {
    return llm.classify(event);
  }
}

export class RouterAgent {
  /** Routes a classified event to exactly one specialist queue. */
  name = "router";
  static ROUTES = {
    [Category.DELAY]: "delay-specialist",
    [Category.DAMAGE]: "damage-specialist",
    [Category.CUSTOMS]: "customs-specialist",
    [Category.CAPACITY]: "capacity-specialist",
    [Category.UNKNOWN]: "human-review-queue",
  };

  run(classification) {
    return RouterAgent.ROUTES[classification.category];
  }
}

class BaseSpecialist {
  name = "specialist";
  summary = "";
  steps = [];

  run(event, classification) {
    return {
      specialist: this.name,
      summary: this.summary.replace("{location}", event.location || "the site"),
      steps: [...this.steps],
      estimated_cost_eur: event.estimated_cost_eur,
      customer_message:
        `Update on shipment ${event.shipment_id || event.event_id}: ` +
        `we have logged '${event.title}' and our ${this.name.replaceAll("-", " ")} ` +
        `team is on it. Severity: ${classification.severity}.`,
    };
  }
}

export class DelaySpecialist extends BaseSpecialist {
  name = "delay-specialist";
  summary = "Re-plan delivery window and notify customer of new ETA ({location}).";
  steps = [
    "Confirm current vehicle position and revised ETA",
    "Check whether a later delivery slot avoids SLA penalty",
    "Send proactive ETA update to customer",
    "Log delay reason code for carrier scorecard",
  ];
}

export class DamageSpecialist extends BaseSpecialist {
  name = "damage-specialist";
  summary = "Quarantine damaged goods, open claim, arrange replacement ({location}).";
  steps = [
    "Quarantine damaged units and attach photo evidence",
    "Open carrier/insurance claim with shipment reference",
    "Decide repair, replace, or refund with customer",
    "Root-cause note for handling team",
  ];
}

export class CustomsSpecialist extends BaseSpecialist {
  name = "customs-specialist";
  summary = "Resolve customs hold: documents, tariff code, duty ({location}).";
  steps = [
    "Identify missing/incorrect clearance documents",
    "Correct tariff code and resubmit declaration",
    "Confirm duty assessment and who pays it",
    "Release shipment and update ETA",
  ];
}

export class CapacitySpecialist extends BaseSpecialist {
  name = "capacity-specialist";
  summary = "Relieve capacity bottleneck with overflow/re-routing ({location}).";
  steps = [
    "Quantify overflow volume and time window",
    "Book overflow storage or spot capacity",
    "Re-route inbound/outbound to balance load",
    "Alert planning team to structural capacity gap",
  ];
}

export class HumanReviewSpecialist extends BaseSpecialist {
  name = "human-review-queue";
  summary = "Unclassified event: a human decides category and owner.";
  steps = ["Human reads the event", "Assign category and specialist", "Reply to requester"];
}

export const SPECIALISTS = Object.fromEntries(
  [
    new DelaySpecialist(),
    new DamageSpecialist(),
    new CustomsSpecialist(),
    new CapacitySpecialist(),
    new HumanReviewSpecialist(),
  ].map((agent) => [agent.name, agent]),
);

const eur = (value) =>
  Math.round(value).toLocaleString("en-US", { maximumFractionDigits: 0 });

export class HumanApprovalGate {
  /**
   * Guardrail: high-impact plans stop here until a human approves.
   *
   * A plan needs approval when it is critical, expensive, for a
   * strategic customer at high severity, or the classifier is unsure.
   * Everything else is auto-resolved -- that split is the whole design.
   */
  name = "human-approval-gate";

  run(event, classification, plan) {
    const reasons = [];
    if (classification.severity === Severity.CRITICAL) {
      reasons.push("critical severity");
    }
    if (plan.estimated_cost_eur >= APPROVAL_COST_THRESHOLD_EUR) {
      reasons.push(
        `estimated cost EUR ${eur(plan.estimated_cost_eur)} ` +
          `>= EUR ${eur(APPROVAL_COST_THRESHOLD_EUR)} threshold`,
      );
    }
    if (event.customer_tier === "strategic" && classification.severity === Severity.HIGH) {
      reasons.push("strategic customer at high severity");
    }
    if (classification.confidence < 0.5) {
      reasons.push(`low classification confidence (${classification.confidence.toFixed(2)})`);
    }

    if (reasons.length) {
      return { required: true, approved: null, reason: reasons.join("; ") };
    }
    return {
      required: false,
      approved: true,
      reason: "within auto-resolution policy (severity, cost, confidence)",
    };
  }
}
