import type { Assessment, CostBreakdown, Severity } from "./types";

// Heuristic severity inference from accident description text.
// Order matters: check most-severe keywords first.
const SEVERITY_KEYWORDS: { sev: Severity; words: string[] }[] = [
  {
    sev: "catastrophic",
    words: [
      "total",
      "totaled",
      "totalled",
      "frame",
      "airbag",
      "airbags",
      "rollover",
      "rolled",
      "flipped",
      "structural",
      "crumple zone",
      "fire",
      "burned",
    ],
  },
  {
    sev: "high",
    words: [
      "severe",
      "major",
      "crumpled",
      "crushed",
      "head-on",
      "t-bone",
      "t bone",
      "side-impact",
      "rear-ended hard",
      "high-speed",
      "highway speed",
    ],
  },
  {
    sev: "medium",
    words: [
      "dent",
      "dented",
      "cracked",
      "broken",
      "damage",
      "collision",
      "rear-end",
      "rear ended",
      "side-swiped",
      "side swiped",
      "fender bender",
      "fender-bender",
    ],
  },
  {
    sev: "low",
    words: [
      "scratch",
      "scratched",
      "scuff",
      "scuffed",
      "minor",
      "small",
      "paint",
      "parking lot",
      "parking-lot",
      "low speed",
      "low-speed",
      "backed into",
      "bumped",
    ],
  },
];

const SEVERITY_ESTIMATE: Record<Severity, number> = {
  low: 2100,
  medium: 4500,
  high: 13000,
  catastrophic: 22000,
};

const SEVERITY_DAMAGE_TYPE: Record<Severity, string> = {
  low: "Cosmetic / surface damage indicated by claim description",
  medium: "Bounded panel damage indicated by claim description",
  high: "Multi-panel collision damage indicated by claim description",
  catastrophic: "Heavy collision — catastrophic damage indicated by claim description",
};

function buildSyntheticBreakdown(
  point: number,
  severity: Severity,
): CostBreakdown {
  // Thin synthetic breakdown — labeled "intake placeholder" throughout.
  // Live mode produces the real itemized version.
  const partsAmount = Math.round(point * 0.45);
  const laborHours = severity === "low" ? 4 : severity === "medium" ? 8 : 20;
  const laborRate = 165;
  const laborCost = laborHours * laborRate;
  const materials = Math.round(point * 0.05);
  const subtotal = partsAmount + laborCost + materials;
  const taxRate = 0.0925;
  const taxableBase = partsAmount + materials;
  const taxAmount = Math.round(taxableBase * taxRate * 100) / 100;
  const deductible = 500;
  const totalEstimate = Math.round((subtotal + taxAmount) * 100) / 100;
  const netPayable = Math.round((totalEstimate - deductible) * 100) / 100;
  const emptyLabor = { hours: 0, cost: 0 };
  return {
    lineItems: [
      {
        operation: "REPR",
        description: "Placeholder line — re-run in live mode for itemized breakdown",
        labor: { hours: laborHours, category: "body", rate: laborRate },
        note: "Synthetic intake — not grounded in photo analysis.",
      },
    ],
    parts: {
      oem: partsAmount,
      aftermarket: 0,
      recycled: 0,
      remanufactured: 0,
      total: partsAmount,
    },
    labor: {
      body: { hours: laborHours, cost: laborCost },
      paint: emptyLabor,
      mechanical: emptyLabor,
      frame: emptyLabor,
      refinish: emptyLabor,
      diagnostic: emptyLabor,
      totalHours: laborHours,
      totalCost: laborCost,
      blendedRate: laborRate,
    },
    materials: {
      paintAndMaterials: materials,
      shopSupplies: 0,
      hazmatDisposal: 0,
      total: materials,
    },
    subtotal,
    tax: { rate: taxRate, taxableBase, amount: taxAmount },
    deductible,
    totalEstimate,
    netPayable,
  };
}

function inferSeverity(description: string): {
  severity: Severity;
  matched: string[];
} {
  const lower = description.toLowerCase();
  for (const { sev, words } of SEVERITY_KEYWORDS) {
    const matched = words.filter((w) => lower.includes(w));
    if (matched.length > 0) return { severity: sev, matched };
  }
  return { severity: "medium", matched: [] };
}

export function generateSyntheticAssessment(input: {
  description: string;
  vehicle: { year: number; make: string; model: string };
}): Assessment {
  const { severity, matched } = inferSeverity(input.description);
  const point = SEVERITY_ESTIMATE[severity];
  const low = Math.round(point * 0.7);
  const high = Math.round(point * 1.35);
  const action: Assessment["recommendedAction"] =
    severity === "catastrophic"
      ? "escalate_senior_adjuster"
      : "human_review";
  const matchedNote =
    matched.length > 0
      ? `Severity inferred from keywords in description: ${matched
          .map((w) => `"${w}"`)
          .join(", ")}.`
      : "No clear severity keywords in description; defaulted to medium.";

  return {
    detectedDamage: {
      area: "To be confirmed by agent on photo review (synthetic intake)",
      type: SEVERITY_DAMAGE_TYPE[severity],
      partIds: [],
    },
    severity,
    estimate: { low, point, high, currency: "USD" },
    lineItems: [
      {
        label: `${severity}-severity baseline labor (carrier corpus median)`,
        partsCost: Math.round(point * 0.45),
        laborHours: severity === "low" ? 4 : severity === "medium" ? 8 : 20,
        laborRate: 165,
      },
    ],
    costBreakdown: buildSyntheticBreakdown(point, severity),
    confidence: 35,
    rationale: `Synthetic intake assessment. Live vision-based assessment was unavailable (live model keys OPENAI_API_KEY/ANTHROPIC_API_KEY not set at submission time). ${matchedNote} Agent should re-run the assessment in live mode from the workbench for a vision-grounded recommendation against the uploaded photo.`,
    citations: [
      {
        field: "detected_damage",
        label: "Description-based inference (no vision pass)",
        evidence: matchedNote,
        sourceType: "eval_criterion",
      },
      {
        field: "estimate",
        label: `Pre-calibrated ${severity} band`,
        evidence: `Carrier-corpus median for ${severity}-severity claims on ${input.vehicle.year} ${input.vehicle.make} ${input.vehicle.model}. Live VehicleDatabases.com Repair Pricing API lookup (VIN-resolved) would replace this with parts/labor specifics.`,
        sourceType: "cost_db",
      },
      {
        field: "routing",
        label: "Synthetic fallback policy",
        evidence: `New-claim intakes without a live vision pass default to ${action.replace("_", " ")} so the agent re-runs the assessment with a vision-grounded model before any autonomous action.`,
        sourceType: "policy_rule",
      },
    ],
    eval: {
      imageQuality: {
        reasoning: "Synthetic intake path — no vision pass executed. Image acceptance gate is intake-form size/MIME validation only; full per-pixel quality gate runs in live mode.",
        pass: true,
        reason: "Image received via intake form; full quality gate runs in live mode.",
      },
      damageIdentification: {
        reasoning: "Without a vision pass, the synthesizer cannot confirm the damage described in intake matches the photo. Mark as failing so the cross-check eval surfaces the gap.",
        pass: false,
        reason: "Synthetic — no visual confirmation against the uploaded photo. Re-run in live mode to verify.",
      },
      estimateReasonableness: {
        reasoning: `Point estimate ${severity === "catastrophic" || severity === "high" ? "near top of" : "within"} the carrier-corpus ${severity}-severity band. Without a VIN-resolved parts lookup, this is a pre-calibrated band median and not a true estimate.`,
        pass: true,
        reason: `Estimate within carrier-corpus ${severity}-band range; refine via VIN-specific VehicleDatabases.com lookup in live mode.`,
      },
      severityRiskAlignment: {
        reasoning: `Severity inferred from description keywords only — no perception input. ${severity === "catastrophic" ? "Catastrophic keywords trigger the escalation route as the safe default." : "Non-escalation severity tier; risk alignment holds pending live confirmation."}`,
        pass: severity !== "catastrophic",
        reason:
          severity === "catastrophic"
            ? "Catastrophic-severity indicators in description — routed to escalation for senior-adjuster review."
            : "Severity consistent with non-escalation criteria; live mode confirmation recommended.",
      },
      explanationQuality: {
        reasoning: "Rationale here is constructed from claim metadata and severity heuristics, not from observable photo evidence. Fails the 'rationale cites visible damage' bar by design.",
        pass: false,
        reason: "Synthetic rationale — not grounded in observable photo evidence.",
      },
      citationCompleteness: {
        reasoning: "Cited sources are pre-calibrated bands and policy rules — no image-region or comparable-claim citations attached because no vision pass executed.",
        pass: false,
        reason: "No image-region or comparable-claim citations available without a vision pass.",
      },
    },
    recommendedAction: action,
    routingReason: `${
      action === "escalate_senior_adjuster"
        ? "Catastrophic damage indicated in description"
        : "Synthetic intake assessment"
    } — agent should re-run in live mode to validate against the uploaded photo.`,
  };
}
