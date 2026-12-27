"""Tests: run with `python -m pytest` or `python -m unittest discover -s tests`."""
import json
import unittest
from pathlib import Path

from triage.agents import HumanApprovalGate, RouterAgent
from triage.llm import classify_rule_based
from triage.models import Category, LogisticsEvent, Severity
from triage.orchestrator import TriageOrchestrator

DATA = Path(__file__).resolve().parents[1] / "data" / "events.json"


def event(**overrides) -> LogisticsEvent:
    base = dict(event_id="T-1", title="Truck delayed", description="Delivery late, stuck in traffic")
    return LogisticsEvent(**{**base, **overrides})


class TestClassifier(unittest.TestCase):
    def test_delay(self):
        self.assertEqual(classify_rule_based(event()).category, Category.DELAY)

    def test_damage_customs_capacity(self):
        cases = [
            ("Crushed pallet, goods broken", Category.DAMAGE),
            ("Customs inspection, tariff documents missing", Category.CUSTOMS),
            ("Warehouse full, no space, overbooked", Category.CAPACITY),
        ]
        for text, expected in cases:
            with self.subTest(text=text):
                result = classify_rule_based(event(title=text, description=text))
                self.assertEqual(result.category, expected)

    def test_unknown_is_low_confidence(self):
        result = classify_rule_based(event(title="Invoice question", description="CSV or PDF?"))
        self.assertEqual(result.category, Category.UNKNOWN)
        self.assertLess(result.confidence, 0.50)

    def test_critical_severity(self):
        result = classify_rule_based(
            event(title="Cold chain delay", description="Critical perishable pharma load delayed")
        )
        self.assertEqual(result.severity, Severity.CRITICAL)


class TestRoutingAndGate(unittest.TestCase):
    def test_router_covers_all_categories(self):
        router = RouterAgent()
        for category in Category:
            classification = classify_rule_based(event())
            classification.category = category
            self.assertTrue(router.run(classification))

    def test_expensive_plan_needs_approval(self):
        result = TriageOrchestrator().triage(event(estimated_cost_eur=25_000))
        self.assertEqual(result.status, "pending_human_approval")
        self.assertTrue(result.approval.required)

    def test_cheap_plan_auto_resolves(self):
        result = TriageOrchestrator().triage(event(estimated_cost_eur=100))
        self.assertEqual(result.status, "auto_resolved")

    def test_human_can_approve_and_reject(self):
        expensive = event(estimated_cost_eur=25_000)
        self.assertEqual(TriageOrchestrator().triage(expensive, True).status, "approved")
        self.assertEqual(TriageOrchestrator().triage(expensive, False).status, "rejected")

    def test_gate_threshold_boundary(self):
        gate = HumanApprovalGate()
        result = TriageOrchestrator().triage(event(estimated_cost_eur=4_999))
        self.assertFalse(result.approval.required)
        self.assertIsNotNone(gate)


class TestEndToEnd(unittest.TestCase):
    def test_dataset_all_events_triaged_with_trace(self):
        events = [LogisticsEvent.from_dict(item) for item in json.loads(DATA.read_text())]
        results = TriageOrchestrator().triage_all(events)
        self.assertEqual(len(results), len(events))
        for result in results:
            self.assertGreaterEqual(len(result.trace), 5)
            self.assertEqual(result.trace[-1].action, "completed")
            json.dumps(result.to_dict())  # must be JSON-serialisable

    def test_dataset_has_both_auto_and_human_paths(self):
        events = [LogisticsEvent.from_dict(item) for item in json.loads(DATA.read_text())]
        statuses = {r.status for r in TriageOrchestrator().triage_all(events)}
        self.assertIn("auto_resolved", statuses)
        self.assertIn("pending_human_approval", statuses)


if __name__ == "__main__":
    unittest.main()
