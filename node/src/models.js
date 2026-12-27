/** Core data models for the multi-agent logistics triage demo. */

export const Category = Object.freeze({
  DELAY: "delay",
  DAMAGE: "damage",
  CUSTOMS: "customs",
  CAPACITY: "capacity",
  UNKNOWN: "unknown",
});

export const Severity = Object.freeze({
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
  CRITICAL: "critical",
});

/** One incoming operational event (synthetic in this demo). */
export class LogisticsEvent {
  constructor({
    event_id,
    title,
    description,
    location = "",
    shipment_id = "",
    customer_tier = "standard", // standard | premium | strategic
    estimated_cost_eur = 0,
  }) {
    this.event_id = String(event_id);
    this.title = String(title);
    this.description = String(description);
    this.location = String(location ?? "");
    this.shipment_id = String(shipment_id ?? "");
    this.customer_tier = String(customer_tier ?? "standard");
    this.estimated_cost_eur = Number(estimated_cost_eur ?? 0);
  }

  static fromDict(data) {
    return new LogisticsEvent(data);
  }
}

export class TriageResult {
  constructor({ event, classification, routed_to, plan, approval, status, trace = [] }) {
    this.event = event;
    this.classification = classification;
    this.routed_to = routed_to;
    this.plan = plan;
    this.approval = approval;
    this.status = status; // auto_resolved | pending_human_approval | approved | rejected
    this.trace = trace;
  }

  toDict() {
    return {
      event: { ...this.event },
      classification: { ...this.classification, signals: [...this.classification.signals] },
      routed_to: this.routed_to,
      plan: { ...this.plan, steps: [...this.plan.steps] },
      approval: { ...this.approval },
      status: this.status,
      trace: this.trace.map((entry) => ({ ...entry })),
    };
  }
}
