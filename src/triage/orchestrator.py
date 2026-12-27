"""Orchestrator: runs the agent graph and records an audit trace."""
from __future__ import annotations

from .agents import SPECIALISTS, HumanApprovalGate, IntakeClassifierAgent, RouterAgent
from .models import LogisticsEvent, TraceEntry, TriageResult


class TriageOrchestrator:
    def __init__(self) -> None:
        self.classifier = IntakeClassifierAgent()
        self.router = RouterAgent()
        self.gate = HumanApprovalGate()

    def triage(
        self, event: LogisticsEvent, human_decision: bool | None = None
    ) -> TriageResult:
        """Run one event through the graph.

        human_decision simulates the approver: True/False resolves a
        pending approval, None leaves it pending (the safe default).
        """
        trace: list[TraceEntry] = []

        def log(agent: str, action: str, detail: str) -> None:
            trace.append(TraceEntry(len(trace) + 1, agent, action, detail))

        log("intake", "received", f"{event.event_id}: {event.title}")

        classification = self.classifier.run(event)
        log(
            self.classifier.name,
            "classified",
            f"{classification.category.value}/{classification.severity.value} "
            f"(confidence {classification.confidence:.2f}) - {classification.rationale}",
        )

        routed_to = self.router.run(classification)
        log(self.router.name, "routed", f"-> {routed_to}")

        plan = SPECIALISTS[routed_to].run(event, classification)
        log(routed_to, "planned", plan.summary)

        approval = self.gate.run(event, classification, plan)
        if approval.required:
            if human_decision is None:
                status = "pending_human_approval"
                log(self.gate.name, "approval_required", approval.reason)
            else:
                approval.approved = human_decision
                status = "approved" if human_decision else "rejected"
                log(
                    self.gate.name,
                    "human_decision",
                    f"{'approved' if human_decision else 'rejected'} ({approval.reason})",
                )
        else:
            status = "auto_resolved"
            log(self.gate.name, "auto_approved", approval.reason)

        log("orchestrator", "completed", f"status={status}")
        return TriageResult(
            event=event,
            classification=classification,
            routed_to=routed_to,
            plan=plan,
            approval=approval,
            status=status,
            trace=trace,
        )

    def triage_all(
        self, events: list[LogisticsEvent], human_decision: bool | None = None
    ) -> list[TriageResult]:
        return [self.triage(event, human_decision) for event in events]
