"""The agents: Intake/Classifier, Router, Specialists, Approval gate.

Each agent is a small, testable unit with one job. The orchestrator
wires them together and records every step in an audit trace.
"""
from __future__ import annotations

from . import llm
from .models import (
    ActionPlan,
    ApprovalDecision,
    Category,
    Classification,
    LogisticsEvent,
    Severity,
)

# Actions above this cost (EUR) or at critical severity need a human.
APPROVAL_COST_THRESHOLD_EUR = 5_000


class IntakeClassifierAgent:
    """Reads a raw event and classifies category + severity."""

    name = "intake-classifier"

    def run(self, event: LogisticsEvent) -> Classification:
        return llm.classify(event)


class RouterAgent:
    """Routes a classified event to exactly one specialist queue."""

    name = "router"
    ROUTES = {
        Category.DELAY: "delay-specialist",
        Category.DAMAGE: "damage-specialist",
        Category.CUSTOMS: "customs-specialist",
        Category.CAPACITY: "capacity-specialist",
        Category.UNKNOWN: "human-review-queue",
    }

    def run(self, classification: Classification) -> str:
        return self.ROUTES[classification.category]


class _BaseSpecialist:
    name = "specialist"
    summary = ""
    steps: list[str] = []

    def run(self, event: LogisticsEvent, classification: Classification) -> ActionPlan:
        return ActionPlan(
            specialist=self.name,
            summary=self.summary.format(location=event.location or "the site"),
            steps=list(self.steps),
            estimated_cost_eur=event.estimated_cost_eur,
            customer_message=(
                f"Update on shipment {event.shipment_id or event.event_id}: "
                f"we have logged '{event.title}' and our {self.name.replace('-', ' ')} "
                f"team is on it. Severity: {classification.severity.value}."
            ),
        )


class DelaySpecialist(_BaseSpecialist):
    name = "delay-specialist"
    summary = "Re-plan delivery window and notify customer of new ETA ({location})."
    steps = [
        "Confirm current vehicle position and revised ETA",
        "Check whether a later delivery slot avoids SLA penalty",
        "Send proactive ETA update to customer",
        "Log delay reason code for carrier scorecard",
    ]


class DamageSpecialist(_BaseSpecialist):
    name = "damage-specialist"
    summary = "Quarantine damaged goods, open claim, arrange replacement ({location})."
    steps = [
        "Quarantine damaged units and attach photo evidence",
        "Open carrier/insurance claim with shipment reference",
        "Decide repair, replace, or refund with customer",
        "Root-cause note for handling team",
    ]


class CustomsSpecialist(_BaseSpecialist):
    name = "customs-specialist"
    summary = "Resolve customs hold: documents, tariff code, duty ({location})."
    steps = [
        "Identify missing/incorrect clearance documents",
        "Correct tariff code and resubmit declaration",
        "Confirm duty assessment and who pays it",
        "Release shipment and update ETA",
    ]


class CapacitySpecialist(_BaseSpecialist):
    name = "capacity-specialist"
    summary = "Relieve capacity bottleneck with overflow/re-routing ({location})."
    steps = [
        "Quantify overflow volume and time window",
        "Book overflow storage or spot capacity",
        "Re-route inbound/outbound to balance load",
        "Alert planning team to structural capacity gap",
    ]


class HumanReviewSpecialist(_BaseSpecialist):
    name = "human-review-queue"
    summary = "Unclassified event: a human decides category and owner."
    steps = ["Human reads the event", "Assign category and specialist", "Reply to requester"]


SPECIALISTS = {
    agent.name: agent
    for agent in (
        DelaySpecialist(),
        DamageSpecialist(),
        CustomsSpecialist(),
        CapacitySpecialist(),
        HumanReviewSpecialist(),
    )
}


class HumanApprovalGate:
    """Guardrail: high-impact plans stop here until a human approves.

    A plan needs approval when it is critical, expensive, for a
    strategic customer at high severity, or the classifier is unsure.
    Everything else is auto-resolved -- that split is the whole design.
    """

    name = "human-approval-gate"

    def run(
        self,
        event: LogisticsEvent,
        classification: Classification,
        plan: ActionPlan,
    ) -> ApprovalDecision:
        reasons = []
        if classification.severity == Severity.CRITICAL:
            reasons.append("critical severity")
        if plan.estimated_cost_eur >= APPROVAL_COST_THRESHOLD_EUR:
            reasons.append(
                f"estimated cost EUR {plan.estimated_cost_eur:,.0f} "
                f">= EUR {APPROVAL_COST_THRESHOLD_EUR:,} threshold"
            )
        if event.customer_tier == "strategic" and classification.severity == Severity.HIGH:
            reasons.append("strategic customer at high severity")
        if classification.confidence < 0.50:
            reasons.append(f"low classification confidence ({classification.confidence:.2f})")

        if reasons:
            return ApprovalDecision(
                required=True, approved=None, reason="; ".join(reasons)
            )
        return ApprovalDecision(
            required=False,
            approved=True,
            reason="within auto-resolution policy (severity, cost, confidence)",
        )
