"""LLM access layer.

Default mode is a local, deterministic rule-based "mock LLM" so the demo
runs anywhere with no API key and no cost. Set TRIAGE_LLM=openai (plus
OPENAI_API_KEY) or TRIAGE_LLM=gemini (plus GEMINI_API_KEY) to classify
events with a real model instead. The agent graph around it is identical:
that is the point of the demo -- reliability lives in the harness
(routing, approval gate, audit trace), not in the model call.
"""
from __future__ import annotations

import json
import os
import urllib.request

from .models import Category, Classification, LogisticsEvent, Severity

# Keyword signals per category. Deliberately transparent: every
# classification can explain exactly which signals fired.
SIGNALS: dict[Category, list[str]] = {
    Category.DELAY: ["delay", "late", "missed", "stuck", "traffic", "breakdown", "reschedule"],
    Category.DAMAGE: ["damage", "broken", "crushed", "wet", "leak", "torn", "dented"],
    Category.CUSTOMS: ["customs", "border", "tariff", "duty", "inspection", "documents", "clearance"],
    Category.CAPACITY: ["capacity", "full", "no space", "overbooked", "overflow", "no driver", "warehouse full"],
}

SEVERITY_SIGNALS: dict[Severity, list[str]] = {
    Severity.CRITICAL: ["critical", "line stop", "perishable", "pharma", "cold chain"],
    Severity.HIGH: ["urgent", "escalation", "penalty", "sla breach"],
    Severity.MEDIUM: ["today", "tomorrow", "priority"],
}


def classify_rule_based(event: LogisticsEvent) -> Classification:
    text = f"{event.title} {event.description}".lower()
    scores: dict[Category, list[str]] = {}
    for category, keywords in SIGNALS.items():
        hits = [kw for kw in keywords if kw in text]
        if hits:
            scores[category] = hits

    if scores:
        category, signals = max(scores.items(), key=lambda item: len(item[1]))
        confidence = min(0.55 + 0.15 * len(signals), 0.95)
        rationale = f"Matched {category.value} signals: {', '.join(signals)}"
    else:
        category, signals, confidence = Category.UNKNOWN, [], 0.30
        rationale = "No category signals matched; routed for human review"

    severity = Severity.LOW
    for level in (Severity.CRITICAL, Severity.HIGH, Severity.MEDIUM):
        if any(kw in text for kw in SEVERITY_SIGNALS[level]):
            severity = level
            break
    if event.customer_tier == "strategic" and severity == Severity.LOW:
        severity = Severity.MEDIUM
    if event.estimated_cost_eur >= 10_000 and severity in (Severity.LOW, Severity.MEDIUM):
        severity = Severity.HIGH

    return Classification(category, severity, confidence, rationale, signals)


def _classify_with_llm(event: LogisticsEvent, provider: str) -> Classification:
    """Classify via OpenAI or Gemini REST APIs (stdlib only, no SDK)."""
    prompt = (
        "Classify this logistics event. Reply with JSON only: "
        '{"category": "delay|damage|customs|capacity|unknown", '
        '"severity": "low|medium|high|critical", "confidence": 0.0-1.0, '
        '"rationale": "one sentence"}\n'
        f"Title: {event.title}\nDescription: {event.description}\n"
        f"Location: {event.location}\nCustomer tier: {event.customer_tier}"
    )
    if provider == "openai":
        url = "https://api.openai.com/v1/chat/completions"
        headers = {"Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}"}
        payload = {
            "model": os.getenv("OPENAI_MODEL", "gpt-4o-mini"),
            "messages": [{"role": "user", "content": prompt}],
            "response_format": {"type": "json_object"},
        }
    else:  # gemini
        model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}"
            f":generateContent?key={os.environ['GEMINI_API_KEY']}"
        )
        headers = {}
        payload = {"contents": [{"parts": [{"text": prompt}]}]}

    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        body = json.loads(response.read())

    if provider == "openai":
        text = body["choices"][0]["message"]["content"]
    else:
        text = body["candidates"][0]["content"]["parts"][0]["text"]
    parsed = json.loads(text.strip().removeprefix("```json").removesuffix("```"))
    return Classification(
        category=Category(parsed["category"]),
        severity=Severity(parsed["severity"]),
        confidence=float(parsed["confidence"]),
        rationale=str(parsed["rationale"]),
        signals=[f"llm:{provider}"],
    )


def classify(event: LogisticsEvent) -> Classification:
    provider = os.getenv("TRIAGE_LLM", "mock").lower()
    if provider in ("openai", "gemini"):
        try:
            return _classify_with_llm(event, provider)
        except Exception as exc:  # never let the model call break triage
            fallback = classify_rule_based(event)
            fallback.rationale += f" (LLM call failed, fell back to rules: {exc})"
            return fallback
    return classify_rule_based(event)
