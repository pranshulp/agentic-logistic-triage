"""CLI demo: python -m triage [--data data/events.json] [--json] [--approve-all]"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

from .models import LogisticsEvent, TriageResult
from .orchestrator import TriageOrchestrator

STATUS_ICON = {
    "auto_resolved": "AUTO ",
    "pending_human_approval": "HUMAN",
    "approved": "OK   ",
    "rejected": "STOP ",
}


def _print_result(result: TriageResult) -> None:
    event, cls = result.event, result.classification
    print(f"\n[{STATUS_ICON[result.status]}] {event.event_id}  {event.title}")
    print(
        f"  {cls.category.value}/{cls.severity.value} "
        f"(confidence {cls.confidence:.2f}) -> {result.routed_to}"
    )
    print(f"  Plan: {result.plan.summary}")
    for step in result.plan.steps:
        print(f"    - {step}")
    print(f"  Approval: {result.approval.reason}")
    print(f"  Status: {result.status}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Multi-agent logistics triage demo")
    parser.add_argument("--data", default="data/events.json", help="events JSON file")
    parser.add_argument("--json", action="store_true", help="print results as JSON")
    parser.add_argument(
        "--approve-all",
        action="store_true",
        help="simulate a human approving every gated plan",
    )
    parser.add_argument("--trace", action="store_true", help="print the audit trace")
    args = parser.parse_args(argv)

    raw = json.loads(Path(args.data).read_text())
    events = [LogisticsEvent.from_dict(item) for item in raw]
    results = TriageOrchestrator().triage_all(
        events, human_decision=True if args.approve_all else None
    )

    if args.json:
        print(json.dumps([r.to_dict() for r in results], indent=2))
        return 0

    print("=" * 72)
    print("MULTI-AGENT LOGISTICS TRIAGE")
    print("Intake -> Router -> Specialist -> Human-approval gate -> Audit trace")
    print("=" * 72)
    for result in results:
        _print_result(result)
        if args.trace:
            for entry in result.trace:
                print(f"    trace {entry.step}. [{entry.agent}] {entry.action}: {entry.detail}")

    counts = Counter(r.status for r in results)
    print("\n" + "-" * 72)
    print(
        f"Summary: {len(results)} events | "
        + " | ".join(f"{status}={count}" for status, count in sorted(counts.items()))
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
