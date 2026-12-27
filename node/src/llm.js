/**
 * LLM access layer.
 *
 * Default mode is a local, deterministic rule-based "mock LLM" so the demo
 * runs anywhere with no API key and no cost. Set TRIAGE_LLM=openai (plus
 * OPENAI_API_KEY) or TRIAGE_LLM=gemini (plus GEMINI_API_KEY) to classify
 * events with a real model instead. The agent graph around it is identical:
 * that is the point of the demo -- reliability lives in the harness
 * (routing, approval gate, audit trace), not in the model call.
 */
import { Category, Severity } from "./models.js";

// Keyword signals per category. Deliberately transparent: every
// classification can explain exactly which signals fired.
export const SIGNALS = {
  [Category.DELAY]: ["delay", "late", "missed", "stuck", "traffic", "breakdown", "reschedule"],
  [Category.DAMAGE]: ["damage", "broken", "crushed", "wet", "leak", "torn", "dented"],
  [Category.CUSTOMS]: ["customs", "border", "tariff", "duty", "inspection", "documents", "clearance"],
  [Category.CAPACITY]: ["capacity", "full", "no space", "overbooked", "overflow", "no driver", "warehouse full"],
};

export const SEVERITY_SIGNALS = {
  [Severity.CRITICAL]: ["critical", "line stop", "perishable", "pharma", "cold chain"],
  [Severity.HIGH]: ["urgent", "escalation", "penalty", "sla breach"],
  [Severity.MEDIUM]: ["today", "tomorrow", "priority"],
};

export function classifyRuleBased(event) {
  const text = `${event.title} ${event.description}`.toLowerCase();
  const scores = [];
  for (const [category, keywords] of Object.entries(SIGNALS)) {
    const hits = keywords.filter((kw) => text.includes(kw));
    if (hits.length) scores.push([category, hits]);
  }

  let category, signals, confidence, rationale;
  if (scores.length) {
    // First category with the most hits wins (matches Python's max()).
    [category, signals] = scores.reduce((best, item) =>
      item[1].length > best[1].length ? item : best,
    );
    confidence = Math.min(0.55 + 0.15 * signals.length, 0.95);
    rationale = `Matched ${category} signals: ${signals.join(", ")}`;
  } else {
    category = Category.UNKNOWN;
    signals = [];
    confidence = 0.3;
    rationale = "No category signals matched; routed for human review";
  }

  let severity = Severity.LOW;
  for (const level of [Severity.CRITICAL, Severity.HIGH, Severity.MEDIUM]) {
    if (SEVERITY_SIGNALS[level].some((kw) => text.includes(kw))) {
      severity = level;
      break;
    }
  }
  if (event.customer_tier === "strategic" && severity === Severity.LOW) {
    severity = Severity.MEDIUM;
  }
  if (
    event.estimated_cost_eur >= 10_000 &&
    (severity === Severity.LOW || severity === Severity.MEDIUM)
  ) {
    severity = Severity.HIGH;
  }

  return { category, severity, confidence, rationale, signals };
}

async function classifyWithLlm(event, provider) {
  const prompt =
    "Classify this logistics event. Reply with JSON only: " +
    '{"category": "delay|damage|customs|capacity|unknown", ' +
    '"severity": "low|medium|high|critical", "confidence": 0.0-1.0, ' +
    '"rationale": "one sentence"}\n' +
    `Title: ${event.title}\nDescription: ${event.description}\n` +
    `Location: ${event.location}\nCustomer tier: ${event.customer_tier}`;

  let url, headers, payload;
  if (provider === "openai") {
    url = "https://api.openai.com/v1/chat/completions";
    headers = { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` };
    payload = {
      model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    };
  } else {
    // gemini
    const model = process.env.GEMINI_MODEL ?? "gemini-2.0-flash";
    url =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}` +
      `:generateContent?key=${process.env.GEMINI_API_KEY}`;
    headers = {};
    payload = { contents: [{ parts: [{ text: prompt }] }] };
  }

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`LLM API returned ${response.status}`);
  const body = await response.json();

  const text =
    provider === "openai"
      ? body.choices[0].message.content
      : body.candidates[0].content.parts[0].text;
  const parsed = JSON.parse(text.trim().replace(/^```json/, "").replace(/```$/, ""));
  if (!Object.values(Category).includes(parsed.category)) {
    throw new Error(`Unknown category: ${parsed.category}`);
  }
  if (!Object.values(Severity).includes(parsed.severity)) {
    throw new Error(`Unknown severity: ${parsed.severity}`);
  }
  return {
    category: parsed.category,
    severity: parsed.severity,
    confidence: Number(parsed.confidence),
    rationale: String(parsed.rationale),
    signals: [`llm:${provider}`],
  };
}

export async function classify(event) {
  const provider = (process.env.TRIAGE_LLM ?? "mock").toLowerCase();
  if (provider === "openai" || provider === "gemini") {
    try {
      return await classifyWithLlm(event, provider);
    } catch (exc) {
      // Never let the model call break triage.
      const fallback = classifyRuleBased(event);
      fallback.rationale += ` (LLM call failed, fell back to rules: ${exc.message ?? exc})`;
      return fallback;
    }
  }
  return classifyRuleBased(event);
}
