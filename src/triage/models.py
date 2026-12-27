"""Core data models for the multi-agent logistics triage demo."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum


class Category(str, Enum):
    DELAY = "delay"
    DAMAGE = "damage"
    CUSTOMS = "customs"
    CAPACITY = "capacity"
    UNKNOWN = "unknown"


class Severity(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


@dataclass
class LogisticsEvent:
    """One incoming operational event (synthetic in this demo)."""

    event_id: str
    title: str
    description: str
    location: str = ""
    shipment_id: str = ""
    customer_tier: str = "standard"  # standard | premium | strategic
    estimated_cost_eur: float = 0.0

    @classmethod
    def from_dict(cls, data: dict) -> "LogisticsEvent":
        return cls(
            event_id=str(data["event_id"]),
            title=str(data["title"]),
            description=str(data["description"]),
            location=str(data.get("location", "")),
            shipment_id=str(data.get("shipment_id", "")),
            customer_tier=str(data.get("customer_tier", "standard")),
            estimated_cost_eur=float(data.get("estimated_cost_eur", 0.0)),
        )


@dataclass
class Classification:
    category: Category
    severity: Severity
    confidence: float  # 0.0 - 1.0
    rationale: str
    signals: list[str] = field(default_factory=list)


@dataclass
class ActionPlan:
    specialist: str
    summary: str
    steps: list[str]
    estimated_cost_eur: float
    customer_message: str


@dataclass
class ApprovalDecision:
    required: bool
    approved: bool | None  # None = pending human decision
    reason: str


@dataclass
class TraceEntry:
    step: int
    agent: str
    action: str
    detail: str


@dataclass
class TriageResult:
    event: LogisticsEvent
    classification: Classification
    routed_to: str
    plan: ActionPlan
    approval: ApprovalDecision
    status: str  # auto_resolved | pending_human_approval | approved | rejected
    trace: list[TraceEntry] = field(default_factory=list)

    def to_dict(self) -> dict:
        data = asdict(self)
        data["classification"]["category"] = self.classification.category.value
        data["classification"]["severity"] = self.classification.severity.value
        return data
